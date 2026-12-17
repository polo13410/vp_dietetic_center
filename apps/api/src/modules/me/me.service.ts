import { BadRequestException, Injectable } from '@nestjs/common';
import { Country, Prisma, Theme } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { LAYOUT_TABS, layoutError, readLayout } from '../../common/layout/patient-layout';
import { parisDay } from '../../common/paris-time';
import { isTableSortKey, TABLE_IDS, validTableSort } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';
import { checkTile } from '../charts/chart-query';

import type { UpdateActivityDto, UpdateLayoutDto, UpdateMeDto, UpdateTableSortDto } from './dto/me.dto';
import { isPng, MAX_SIGNATURE_BYTES, pngDataUrl } from './signature';

/** Bound on the stored display preferences: a few sorts and layouts, never more. */
export const MAX_UI_BYTES = 64 * 1024;

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Her display preferences as stored, with only the sorts and layouts that are still valid (a
 * column or a block may have gone since it was saved). Other keys are given as they are.
 */
export function readUi(raw: unknown): JsonObject & { tables: JsonObject; layouts: JsonObject } {
  const ui = isObject(raw) ? raw : {};
  const stored = isObject(ui.tables) ? ui.tables : {};
  const tables: JsonObject = {};
  for (const id of TABLE_IDS) {
    const sort = validTableSort(id, stored[id]);
    if (sort) tables[id] = sort;
  }
  const layouts: JsonObject = { ...(isObject(ui.layouts) ? ui.layouts : {}) };
  for (const tab of LAYOUT_TABS) {
    const blocks = readLayout(tab, layouts[tab]);
    if (blocks) layouts[tab] = { blocks };
    else delete layouts[tab];
  }
  return { ...ui, tables, layouts };
}

/** Who she is, printed on her invoices. Where she consults is in her practices. */
const ACTIVITY_FIELDS = [
  'practiceName',
  'siret',
  'adeli',
  'rpps',
  'gln',
  'rcc',
  'vatMention',
  'invoiceFooter',
] as const;

/** The signed-in user's own profile, appearance and activity (settings page). */
@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        twoFactorEnabledAt: true,
        twoFactorRecoveryCodes: true,
        preferences: { select: { theme: true, ui: true } },
        practice: { select: { country: true } },
      },
    });
    const { preferences, twoFactorRecoveryCodes, practice, ...profile } = user;
    return {
      ...profile,
      theme: preferences?.theme ?? Theme.SYSTEM,
      recoveryCodesLeft: twoFactorRecoveryCodes.length,
      currency: practice?.country === Country.CH ? 'CHF' : 'EUR',
      ui: readUi(preferences?.ui),
    };
  }

  /**
   * Saves the sort of one table (`none`: back to its default order). Only a listed table and
   * column is accepted; the other tables' sorts and the other keys of her preferences are kept.
   */
  async updateTableSort(userId: string, { tableId, key, dir }: UpdateTableSortDto) {
    if (!isTableSortKey(tableId, key)) throw new BadRequestException('Cette colonne ne peut pas être triée.');
    return this.changeUi(userId, (ui) => {
      const tables = { ...(isObject(ui.tables) ? ui.tables : {}) };
      if (dir === 'none') delete tables[tableId];
      else tables[tableId] = { key, dir };
      return { ...ui, tables };
    });
  }

  /**
   * Saves her layout of one tab of the patient's file (null: back to the default one). Only the
   * tab's own blocks, once each, at a width they take, are accepted; the allergies cannot be
   * hidden. A pinned chart must be one she can draw (its source, measure, axes and period).
   * The other tabs' layouts, the sorts and the other keys of her preferences are kept.
   */
  async updateLayout(user: AccessUser, { tab, blocks }: UpdateLayoutDto) {
    if (blocks) {
      const error = layoutError(tab, blocks);
      if (error) throw new BadRequestException(error);
      const today = parisDay(new Date());
      for (const { chart } of blocks) if (chart) checkTile(chart, user, today);
    }
    return this.changeUi(user.id, (ui) => {
      const layouts = { ...(isObject(ui.layouts) ? ui.layouts : {}) };
      if (blocks)
        layouts[tab] = {
          blocks: blocks.map(({ id, size, hidden, chart }) => ({
            id,
            size,
            hidden,
            ...(chart && { chart: { title: chart.title.trim(), source: chart.source, metric: chart.metric, x: chart.x, ...(chart.breakdown && { breakdown: chart.breakdown }), range: chart.range } }),
          })),
        };
      else delete layouts[tab];
      return { ...ui, layouts };
    });
  }

  /** Changes her display preferences in one go, within their size bound; gives her profile back. */
  private async changeUi(userId: string, change: (ui: JsonObject) => JsonObject) {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.userPreferences.findUnique({ where: { userId }, select: { ui: true } });
      const next = change(isObject(current?.ui) ? current.ui : {}) as Prisma.InputJsonObject;
      if (JSON.stringify(next).length > MAX_UI_BYTES) {
        throw new BadRequestException('Vos préférences d’affichage sont trop volumineuses.');
      }
      await tx.userPreferences.upsert({
        where: { userId },
        create: { userId, ui: next },
        update: { ui: next },
      });
    });
    return this.getProfile(userId);
  }

  async updateProfile(userId: string, dto: UpdateMeDto) {
    const { theme, ...fields } = dto;
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(fields).length > 0) {
        await tx.user.update({ where: { id: userId }, data: fields });
      }
      if (theme) {
        await tx.userPreferences.upsert({
          where: { userId },
          create: { userId, theme },
          update: { theme },
        });
      }
    });
    return this.getProfile(userId);
  }

  async getActivity(userId: string) {
    const activity = await this.prisma.practitionerProfile.findUnique({
      where: { userId },
      include: { signature: { select: { image: true } } },
    });
    // Nothing filled in yet: every field is empty
    const fields = Object.fromEntries(ACTIVITY_FIELDS.map((field) => [field, activity?.[field] ?? null])) as Record<
      (typeof ACTIVITY_FIELDS)[number],
      string | null
    >;
    return { ...fields, country: activity?.country ?? Country.FR, signature: activity?.signature ? pngDataUrl(activity.signature.image) : null };
  }

  /**
   * Her new signature, printed on the invoices issued from now on. The previous one is kept:
   * the invoices issued with it still print it.
   */
  async setSignature(userId: string, file: { buffer: Buffer; size: number } | undefined) {
    if (!file) throw new BadRequestException('Aucun fichier fourni');
    if (file.size > MAX_SIGNATURE_BYTES) {
      throw new BadRequestException('L’image de la signature ne doit pas dépasser 500 Ko.');
    }
    if (!isPng(file.buffer)) throw new BadRequestException('La signature doit être une image PNG.');
    await this.prisma.$transaction(async (tx) => {
      const signature = await tx.practitionerSignature.create({
        data: { practitionerId: userId, image: Uint8Array.from(file.buffer) },
      });
      await tx.practitionerProfile.upsert({
        where: { userId },
        create: { userId, signatureId: signature.id },
        update: { signatureId: signature.id },
      });
    });
    return this.getActivity(userId);
  }

  /** No signature on the invoices issued from now on (those issued keep theirs). */
  async removeSignature(userId: string) {
    await this.prisma.practitionerProfile.updateMany({ where: { userId }, data: { signatureId: null } });
    return this.getActivity(userId);
  }

  async updateActivity(userId: string, dto: UpdateActivityDto) {
    await this.prisma.practitionerProfile.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
    return this.getActivity(userId);
  }
}

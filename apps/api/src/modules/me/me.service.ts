import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, Theme } from '@prisma/client';

import { isTableSortKey, TABLE_IDS, validTableSort } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';

import type { UpdateActivityDto, UpdateMeDto, UpdateTableSortDto } from './dto/me.dto';

/** Bound on the stored display preferences: a few sorts and layouts, never more. */
export const MAX_UI_BYTES = 64 * 1024;

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Her display preferences as stored, with only the sorts that are still valid (a column may have
 * gone since it was saved). Keys other than `tables` (`layouts`…) are given as they are.
 */
export function readUi(raw: unknown): JsonObject & { tables: JsonObject } {
  const ui = isObject(raw) ? raw : {};
  const stored = isObject(ui.tables) ? ui.tables : {};
  const tables: JsonObject = {};
  for (const id of TABLE_IDS) {
    const sort = validTableSort(id, stored[id]);
    if (sort) tables[id] = sort;
  }
  return { ...ui, tables };
}

/** Who she is, printed on her invoices. Where she consults is in her practices. */
const ACTIVITY_FIELDS = [
  'practiceName',
  'siret',
  'adeliRpps',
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
      },
    });
    const { preferences, twoFactorRecoveryCodes, ...profile } = user;
    return {
      ...profile,
      theme: preferences?.theme ?? Theme.SYSTEM,
      recoveryCodesLeft: twoFactorRecoveryCodes.length,
      ui: readUi(preferences?.ui),
    };
  }

  /**
   * Saves the sort of one table (`none`: back to its default order). Only a listed table and
   * column is accepted; the other tables' sorts and the other keys of her preferences are kept.
   */
  async updateTableSort(userId: string, { tableId, key, dir }: UpdateTableSortDto) {
    if (!isTableSortKey(tableId, key)) throw new BadRequestException('Cette colonne ne peut pas être triée.');
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.userPreferences.findUnique({ where: { userId }, select: { ui: true } });
      const ui = isObject(current?.ui) ? current.ui : {};
      const tables = { ...(isObject(ui.tables) ? ui.tables : {}) };
      if (dir === 'none') delete tables[tableId];
      else tables[tableId] = { key, dir };
      const next = { ...ui, tables } as Prisma.InputJsonObject;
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
    const activity = await this.prisma.practitionerProfile.findUnique({ where: { userId } });
    // Nothing filled in yet: every field is empty
    return Object.fromEntries(ACTIVITY_FIELDS.map((field) => [field, activity?.[field] ?? null])) as Record<
      (typeof ACTIVITY_FIELDS)[number],
      string | null
    >;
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

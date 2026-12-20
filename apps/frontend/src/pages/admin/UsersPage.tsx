import type { CreateUserDto, TableSortKey, UpdateUserDto, UserDto } from '@vp/types';
import { MoreHorizontal, Plus, Search, UserX } from 'lucide-react';
import { useState } from 'react';

import { UserFormDialog } from '../../components/admin/UserFormDialog';
import { ConfirmDialog } from '../../components/shared/ConfirmDialog';
import { EmptyState } from '../../components/shared/EmptyState';
import { PageHeader } from '../../components/shared/PageHeader';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { ColumnFilter } from '../../components/shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../../components/shared/table/FilteredEmptyRow';
import { SortableHeader } from '../../components/shared/table/SortableHeader';
import { TableFiltersBar } from '../../components/shared/table/TableFiltersBar';
import { actionCell, cell, headCell, tableHead } from '../../components/shared/table/rhythm';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { LoadingSpinner } from '../../components/ui/loading-screen';
import { useCurrentUser, useIsRole } from '../../hooks/useAuth';
import { useClientTable } from '../../hooks/useClientTable';
import { useCreateUser, useDeleteUser, useResetTwoFactor, useUpdateUser, useUsers } from '../../hooks/useUsers';
import type { ClientColumn, ColumnFilterDef } from '../../lib/table';
import { cn } from '../../lib/utils';

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administratrice',
  PRATICIENNE: 'Praticienne',
  ASSISTANTE: 'Assistante',
};

function countLabel(count: number) {
  return `${count} compte${count > 1 ? 's' : ''}`;
}

type Column = TableSortKey<'users'>;

const HEADERS: [Column, string][] = [
  ['name', 'Nom'],
  ['email', 'E-mail'],
  ['role', 'Rôle'],
  ['status', 'Statut'],
  ['twoFactor', 'Double authentification'],
];

const FILTERS: Record<Column, ColumnFilterDef> = {
  name: { type: 'text' },
  email: { type: 'text' },
  role: { type: 'enum', options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })) },
  status: {
    type: 'enum',
    options: [
      { value: 'ACTIVE', label: 'Actif' },
      { value: 'DISABLED', label: 'Désactivé' },
    ],
  },
  twoFactor: {
    type: 'enum',
    options: [
      { value: 'ON', label: 'Active' },
      { value: 'TODO', label: 'À configurer' },
    ],
  },
};

const COLUMNS: Record<Column, ClientColumn<UserDto>> = {
  name: { sortValue: (u) => `${u.lastName} ${u.firstName}`, filterValue: (u) => `${u.firstName} ${u.lastName}` },
  email: { sortValue: (u) => u.email },
  role: { sortValue: (u) => ROLE_LABELS[u.role] ?? u.role, filterValue: (u) => u.role },
  status: { sortValue: (u) => (u.isActive ? 'Actif' : 'Désactivé'), filterValue: (u) => (u.isActive ? 'ACTIVE' : 'DISABLED') },
  twoFactor: {
    sortValue: (u) => (u.twoFactorEnabledAt ? 'Active' : 'À configurer'),
    filterValue: (u) => (u.twoFactorEnabledAt ? 'ON' : 'TODO'),
  },
};

export default function UsersPage() {
  const isAdmin = useIsRole('ADMIN');
  const { data: users, isLoading } = useUsers();
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const resetTwoFactor = useResetTwoFactor();
  const me = useCurrentUser();

  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserDto | null>(null);
  const [resetTarget, setResetTarget] = useState<UserDto | null>(null);

  const query = search.trim().toLowerCase();
  const filtered = users?.filter(
    (u) =>
      !query ||
      u.firstName.toLowerCase().includes(query) ||
      u.lastName.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query),
  );
  const table = useClientTable('users', { key: 'name', dir: 'asc' }, filtered ?? [], COLUMNS);

  if (!isAdmin) return null;

  const handleCreate = () => {
    setEditingUser(null);
    setFormOpen(true);
  };

  const handleEdit = (user: UserDto) => {
    setEditingUser(user);
    setFormOpen(true);
  };

  const handleFormSubmit = (data: CreateUserDto | UpdateUserDto) => {
    if (editingUser) {
      updateUser.mutate(
        { id: editingUser.id, dto: data as UpdateUserDto },
        { onSuccess: () => setFormOpen(false) },
      );
    } else {
      createUser.mutate(data as CreateUserDto, { onSuccess: () => setFormOpen(false) });
    }
  };

  const handleReset = () => {
    if (!resetTarget) return;
    resetTwoFactor.mutate(resetTarget.id, { onSuccess: () => setResetTarget(null) });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    deleteUser.mutate(deleteTarget.id, { onSuccess: () => setDeleteTarget(null) });
  };

  return (
    <>
      <PageHeader
        area="users"
        title="Utilisateurs"
        subtitle={users ? `${countLabel(users.length)} pouvant se connecter à l’application` : undefined}
        actions={
          <Button onClick={handleCreate}>
            <Plus /> Nouveau compte
          </Button>
        }
      />

      <div className="space-y-6">
        <Card className="flex flex-wrap items-center gap-3 p-3">
          <label htmlFor="users-search" className="sr-only">
            Rechercher un compte
          </label>
          <div className="relative min-w-[16rem] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="users-search"
              type="search"
              placeholder="Rechercher par nom ou e-mail"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
        </Card>

        <Card className="overflow-hidden">
          {isLoading ? (
            <LoadingSpinner />
          ) : !filtered?.length ? (
            query ? (
              <EmptyState
                icon={UserX}
                title="Aucun compte ne correspond à cette recherche"
                description="Vérifiez l’orthographe du nom ou de l’adresse e-mail"
                action={
                  <Button variant="outline" onClick={() => setSearch('')}>
                    Effacer la recherche
                  </Button>
                }
              />
            ) : (
              <EmptyState
                illustration="pear"
                title="Aucun compte pour l’instant"
                action={
                  <Button onClick={handleCreate}>
                    <Plus /> Nouveau compte
                  </Button>
                }
              />
            )
          ) : (
            <>
              <TableFiltersBar activeCount={table.activeCount} onReset={table.reset} shown={table.rows.length} />
              <div className="overflow-x-auto">
                <table className="w-full text-base">
                  <thead className={tableHead}>
                    <tr className="border-b border-border">
                      {HEADERS.map(([key, label]) => (
                        <SortableHeader
                          key={key}
                          label={label}
                          sortKey={key}
                          sort={table.sort}
                          onSort={table.toggle}
                          filter={
                            <ColumnFilter
                              label={label}
                              def={FILTERS[key]}
                              value={table.filters[key]}
                              onChange={(value) => table.setFilter(key, value)}
                            />
                          }
                        />
                      ))}
                      <th scope="col" className={headCell}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {table.rows.length === 0 && (
                      <FilteredEmptyRow colSpan={HEADERS.length + 1} onReset={table.reset} />
                    )}
                    {table.rows.map((user) => (
                      <tr key={user.id}>
                        <td className={cell}>
                          <span className="font-medium">
                            {user.firstName} {user.lastName}
                          </span>
                        </td>
                        <td className={cn(cell, 'whitespace-nowrap text-muted-foreground')}>{user.email}</td>
                        <td className={cn(cell, 'whitespace-nowrap')}>{ROLE_LABELS[user.role] ?? user.role}</td>
                        <td className={cell}>
                          {user.isActive ? (
                            <StatusBadge status="ACTIVE" label="Actif" tone="success" />
                          ) : (
                            <StatusBadge status="DISABLED" label="Désactivé" tone="danger" />
                          )}
                        </td>
                        <td className={cn(cell, 'text-muted-foreground')}>
                          {user.twoFactorEnabledAt ? 'Active' : 'À configurer'}
                        </td>
                        <td className={cn(actionCell, 'text-right')}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Actions pour le compte de ${user.firstName} ${user.lastName}`}
                              >
                                <MoreHorizontal aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleEdit(user)}>Modifier</DropdownMenuItem>
                              {user.twoFactorEnabledAt && user.id !== me?.id && (
                                <DropdownMenuItem onClick={() => setResetTarget(user)}>
                                  Réinitialiser la double authentification
                                </DropdownMenuItem>
                              )}
                              {user.isActive && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem className="text-destructive" onClick={() => setDeleteTarget(user)}>
                                    Désactiver le compte
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        user={editingUser}
        onSubmit={handleFormSubmit}
        isPending={createUser.isPending || updateUser.isPending}
      />

      <ConfirmDialog
        open={!!resetTarget}
        onOpenChange={(open) => !open && setResetTarget(null)}
        title={`Réinitialiser la double authentification de ${resetTarget?.firstName ?? ''} ${resetTarget?.lastName ?? ''} ?`}
        description="À faire si elle a perdu son téléphone. Elle est déconnectée partout et configurera une nouvelle application d’authentification à sa prochaine connexion. Vérifiez d’abord que c’est bien elle qui le demande."
        confirmLabel="Réinitialiser"
        variant="destructive"
        loading={resetTwoFactor.isPending}
        onConfirm={handleReset}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Désactiver le compte de ${deleteTarget?.firstName ?? ''} ${deleteTarget?.lastName ?? ''} ?`}
        description="Cette personne ne pourra plus se connecter. Ses données restent dans l’application."
        confirmLabel="Désactiver le compte"
        variant="destructive"
        loading={deleteUser.isPending}
        onConfirm={handleDelete}
      />
    </>
  );
}

'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  CheckCircle2,
  Clock,
  Mail,
  Phone,
  Shield,
  Building2,
  Send,
  Loader2,
  CreditCard,
  AlertCircle,
  Trash2,
  Pencil,
  Tag,
} from 'lucide-react';
import { resendInvite } from '@/app/actions/resendInvite';
import { removeMember } from '@/app/actions/removeMember';
import { assignSeat } from '@/app/actions/seats';
import { updateMemberDetails } from '@/app/actions/memberDetails';
import { Modal } from '@/components/Modal';
import HeadshotImage from '@/components/HeadshotImage';

// An industry seat in the club. Seats drive the marketing website's Member
// Directory: a member is listed there under the seat they hold.
export interface SeatOption {
  id: string;
  industry: string;
}

export interface RosterRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  title: string | null;
  headshot: string | null;
  isDirector: boolean;
  isAdmin: boolean;
  joined: boolean;
  // Whether this member is billed (regular members are; directors/admins aren't).
  billable: boolean;
  // Whether their membership subscription is active/trialing.
  paid: boolean;
  // Whether the viewer is allowed to remove this member from the roster
  // (never themselves; directors can't remove fellow directors or admins).
  removable: boolean;
  // The industry seat this member holds in the club, if any.
  seat: SeatOption | null;
  // Director/admin-written leadership labels ("Vice President", ...).
  labels: string[];
  // members.member_since (YYYY-MM-DD), and the record's creation date used
  // as a fallback for display when it is empty.
  memberSince: string | null;
  createdOn: string | null;
}

type StatusFilter = 'all' | 'joined' | 'not_joined';
type PaymentFilter = 'all' | 'paid' | 'unpaid';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export function RosterTable({
  rows,
  openSeats,
  showPayment = false,
}: {
  rows: RosterRow[];
  openSeats: SeatOption[];
  showPayment?: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [payment, setPayment] = useState<PaymentFilter>('all');

  // Member whose leadership labels / member since are being edited.
  const [editing, setEditing] = useState<RosterRow | null>(null);

  // Member awaiting the "Are you sure?" confirmation before removal.
  const [pendingRemoval, setPendingRemoval] = useState<RosterRow | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  function closeRemovalModal() {
    if (removing) return;
    setPendingRemoval(null);
    setRemoveError(null);
  }

  async function confirmRemoval() {
    if (!pendingRemoval || removing) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      const result = await removeMember(pendingRemoval.id);
      if (result.success) {
        setPendingRemoval(null);
        // The roster rows come from the server; refresh so the removed member
        // disappears immediately.
        router.refresh();
      } else {
        setRemoveError(result.message || 'Could not remove this member.');
      }
    } catch {
      setRemoveError('Something went wrong. Try again.');
    } finally {
      setRemoving(false);
    }
  }

  const joinedCount = useMemo(() => rows.filter((r) => r.joined).length, [rows]);
  const notJoinedCount = rows.length - joinedCount;
  const paidCount = useMemo(() => rows.filter((r) => r.billable && r.paid).length, [rows]);
  const unpaidCount = useMemo(() => rows.filter((r) => r.billable && !r.paid).length, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (status === 'joined' && !r.joined) return false;
      if (status === 'not_joined' && r.joined) return false;
      if (showPayment && payment === 'paid' && !(r.billable && r.paid)) return false;
      if (showPayment && payment === 'unpaid' && !(r.billable && !r.paid)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.company || '').toLowerCase().includes(q) ||
        (r.title || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, status, payment, showPayment]);

  const tabs: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All members', count: rows.length },
    { key: 'joined', label: 'Joined the app', count: joinedCount },
    { key: 'not_joined', label: 'Not joined yet', count: notJoinedCount },
  ];

  const paymentTabs: { key: PaymentFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: rows.filter((r) => r.billable).length },
    { key: 'paid', label: 'Paid', count: paidCount },
    { key: 'unpaid', label: 'Unpaid', count: unpaidCount },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Summary scorecards */}
      <div className={`grid grid-cols-1 gap-4 ${showPayment ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        <SummaryCard
          label="Active members"
          value={rows.length}
          icon={<Building2 className="h-5 w-5 text-primary" />}
        />
        <SummaryCard
          label="Joined the app"
          value={joinedCount}
          icon={<CheckCircle2 className="h-5 w-5 text-primary" />}
        />
        {showPayment ? (
          <>
            <SummaryCard
              label="Paid members"
              value={paidCount}
              icon={<CreditCard className="h-5 w-5 text-primary" />}
            />
            <SummaryCard
              label="Unpaid members"
              value={unpaidCount}
              icon={<AlertCircle className="h-5 w-5 text-accent" />}
            />
          </>
        ) : (
          <SummaryCard
            label="Not joined yet"
            value={notJoinedCount}
            icon={<Clock className="h-5 w-5 text-accent" />}
          />
        )}
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatus(t.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                status === t.key
                  ? 'bg-primary text-white'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
              <span
                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                  status === t.key ? 'bg-white/20 text-white' : 'bg-white text-gray-900'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, company…"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {showPayment && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Payment</span>
          {paymentTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setPayment(t.key)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                payment === t.key
                  ? 'bg-primary text-white'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
              <span
                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                  payment === t.key ? 'bg-white/20 text-white' : 'bg-white text-gray-900'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Roster */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white p-10 text-center text-muted-foreground shadow-card">
          No members match your filters.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-card">
          {/* Desktop table — swaps to cards below `lg` to match AppShell's mobile breakpoint */}
          <table className="hidden w-full text-left lg:table">
            <thead>
              <tr className="border-b border-gray-100 text-xs font-semibold uppercase tracking-wide text-gray-500">
                <th className="px-6 py-3">Member</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">Company</th>
                <th className="px-6 py-3">Seat</th>
                <th className="px-6 py-3">App status</th>
                {showPayment && <th className="px-6 py-3">Payment</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-gray-50 last:border-0 transition-colors hover:bg-slate-50"
                >
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <MemberLink row={r}>
                        {(r.isAdmin || r.isDirector) && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-secondary/10 px-2 py-0.5 text-xs font-bold text-secondary">
                            <Shield className="h-3 w-3" />
                            {r.isAdmin ? 'Admin' : 'Director'}
                          </span>
                        )}
                      </MemberLink>
                      {r.removable && (
                        <RemoveMemberButton row={r} onClick={setPendingRemoval} />
                      )}
                    </div>
                    <MemberDetailsLine row={r} onEdit={setEditing} />
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-900">
                    <div className="flex items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-gray-400" />
                      <a
                        href={`mailto:${r.email}`}
                        className="text-primary transition-colors hover:text-secondary"
                      >
                        {r.email}
                      </a>
                    </div>
                    {r.phone && (
                      <div className="mt-1 flex items-center gap-2 text-gray-500">
                        <Phone className="h-3.5 w-3.5 text-gray-400" />
                        {r.phone}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-900">
                    {r.company || <span className="text-gray-400">—</span>}
                  </td>
                  <td className="px-6 py-4">
                    <SeatSelect row={r} openSeats={openSeats} />
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col items-start gap-2">
                      <StatusBadge joined={r.joined} />
                      {!r.joined && <ResendInviteButton memberId={r.id} />}
                    </div>
                  </td>
                  {showPayment && (
                    <td className="px-6 py-4">
                      <PaymentBadge paid={r.paid} billable={r.billable} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile cards */}
          <div className="divide-y divide-gray-50 lg:hidden">
            {filtered.map((r) => (
              <div key={r.id} className="flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <MemberLink row={r} />
                    {r.removable && (
                      <RemoveMemberButton row={r} onClick={setPendingRemoval} />
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge joined={r.joined} />
                    {showPayment && <PaymentBadge paid={r.paid} billable={r.billable} />}
                    {!r.joined && <ResendInviteButton memberId={r.id} />}
                  </div>
                </div>
                <div className="flex flex-col gap-1 text-sm">
                  <a
                    href={`mailto:${r.email}`}
                    className="flex items-center gap-2 text-primary"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    <span className="min-w-0 break-all">{r.email}</span>
                  </a>
                  {r.phone && (
                    <div className="flex items-center gap-2 text-gray-500">
                      <Phone className="h-3.5 w-3.5 text-gray-400" />
                      {r.phone}
                    </div>
                  )}
                  {r.company && (
                    <div className="flex items-center gap-2 text-gray-500">
                      <Building2 className="h-3.5 w-3.5 text-gray-400" />
                      {r.company}
                    </div>
                  )}
                </div>
                <MemberDetailsLine row={r} onEdit={setEditing} />
                <SeatSelect row={r} openSeats={openSeats} />
              </div>
            ))}
          </div>
        </div>
      )}

      {editing && <MemberDetailsModal row={editing} onClose={() => setEditing(null)} />}

      {/* "Are you sure?" confirmation before a member is removed. */}
      {pendingRemoval && (
        <Modal title="Remove member?" onClose={closeRemovalModal}>
          <p className="text-sm leading-relaxed text-gray-600">
            Are you sure you want to remove{' '}
            <span className="font-semibold text-foreground">{pendingRemoval.name}</span>{' '}
            from your roster? They will be marked inactive and their profile will
            no longer be public.
          </p>
          {removeError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {removeError}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={closeRemovalModal}
              disabled={removing}
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmRemoval}
              disabled={removing}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {removing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {removing ? 'Removing…' : 'Yes, remove member'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Avatar + name + title, linking to the member's profile. `from=roster` makes
// the profile's back link return here instead of the directory.
function MemberLink({ row, children }: { row: RosterRow; children?: React.ReactNode }) {
  return (
    <Link
      href={`/directory/${row.id}?from=roster`}
      className="group flex min-w-0 items-center gap-3 rounded-lg"
    >
      <Avatar name={row.name} headshot={row.headshot} />
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-semibold text-foreground transition-colors group-hover:text-primary">
          {row.name}
          {children}
        </div>
        {row.title && <div className="text-sm text-gray-500">{row.title}</div>}
      </div>
    </Link>
  );
}

function RemoveMemberButton({
  row,
  onClick,
}: {
  row: RosterRow;
  onClick: (row: RosterRow) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onClick(row)}
      aria-label={`Remove ${row.name} from the roster`}
      title="Remove from roster"
      className="rounded-lg p-1 text-gray-300 transition-colors hover:bg-red-50 hover:text-red-600"
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}

function SummaryCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-gray-100 bg-white p-5 shadow-card">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-muted">
        {icon}
      </div>
      <div>
        <div className="text-2xl font-bold text-foreground">{value}</div>
        <div className="text-sm text-gray-500">{label}</div>
      </div>
    </div>
  );
}

function Avatar({ name, headshot }: { name: string; headshot: string | null }) {
  return (
    <HeadshotImage
      src={headshot}
      alt={name}
      className="h-10 w-10 flex-shrink-0 rounded-full object-cover"
      fallback={
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
          {initials(name)}
        </div>
      }
    />
  );
}

// Picks the member's industry seat. Lists the seat they hold (if any) plus the
// club's open seats; choosing "No seat" releases theirs. The website's Member
// Directory reflects the change within about a minute.
function SeatSelect({ row, openSeats }: { row: RosterRow; openSeats: SeatOption[] }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = row.seat
    ? [row.seat, ...openSeats].sort((a, b) => a.industry.localeCompare(b.industry))
    : [...openSeats].sort((a, b) => a.industry.localeCompare(b.industry));

  async function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value || null;
    if (saving || next === (row.seat?.id ?? null)) return;
    setSaving(true);
    setError(null);
    try {
      const result = await assignSeat(row.id, next);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.message || 'Could not update the seat.');
        router.refresh();
      }
    } catch {
      setError('Something went wrong. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-2">
        <select
          value={row.seat?.id ?? ''}
          onChange={handleChange}
          disabled={saving}
          aria-label={`Industry seat for ${row.name}`}
          className="max-w-56 rounded-lg border border-gray-200 bg-white py-1.5 pl-2 pr-8 text-sm text-gray-900 outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="">No seat</option>
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.industry}
            </option>
          ))}
        </select>
        {saving && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
      </div>
      {error && <span className="max-w-56 text-xs text-red-600">{error}</span>}
    </div>
  );
}

type InviteState = 'idle' | 'sending' | 'sent' | 'error';

function ResendInviteButton({ memberId }: { memberId: string }) {
  const [state, setState] = useState<InviteState>('idle');
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    if (state === 'sending') return;
    setState('sending');
    setError(null);
    try {
      const result = await resendInvite(memberId);
      if (result.success) {
        setState('sent');
      } else {
        setState('error');
        setError(result.message || 'Could not send invite.');
      }
    } catch {
      setState('error');
      setError('Something went wrong. Try again.');
    }
  }

  if (state === 'sent') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Invite sent
      </span>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={state === 'sending'}
        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-white px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {state === 'sending' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Send className="h-3.5 w-3.5" />
        )}
        {state === 'sending' ? 'Sending…' : state === 'error' ? 'Retry invite' : 'Resend invite'}
      </button>
      {state === 'error' && error && (
        <span className="max-w-48 text-xs text-red-600">{error}</span>
      )}
    </div>
  );
}

function PaymentBadge({ paid, billable }: { paid: boolean; billable: boolean }) {
  // Directors/admins aren't billed — nothing to show.
  if (!billable) {
    return <span className="text-sm text-gray-400">—</span>;
  }
  if (paid) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-0.5 text-sm font-medium text-emerald-700">
        <CreditCard className="h-3.5 w-3.5" />
        Paid
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-0.5 text-sm font-medium text-red-700">
      <AlertCircle className="h-3.5 w-3.5" />
      Unpaid
    </span>
  );
}

function StatusBadge({ joined }: { joined: boolean }) {
  if (joined) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-0.5 text-sm font-medium text-primary">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Joined
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-3 py-0.5 text-sm font-medium text-gray-900">
      <Clock className="h-3.5 w-3.5" />
      Invited
    </span>
  );
}

function formatSince(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// Leadership labels and "Member since" under the member's name, with an edit
// button for directors and admins (everyone who can see the roster).
function MemberDetailsLine({ row, onEdit }: { row: RosterRow; onEdit: (row: RosterRow) => void }) {
  const since = row.memberSince ?? row.createdOn;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-[52px] lg:pl-[52px]">
      {row.labels.map((label) => (
        <span
          key={label}
          className="inline-flex items-center gap-1 rounded-full bg-accent/25 px-2 py-0.5 text-xs font-semibold text-gray-900"
        >
          <Tag className="h-3 w-3" aria-hidden="true" />
          {label}
        </span>
      ))}
      {since && (
        <span className="text-xs text-gray-500" title={row.memberSince ? undefined : 'Not set. Showing the date their record was created.'}>
          Member since {formatSince(since)}
          {!row.memberSince && '*'}
        </span>
      )}
      <button
        type="button"
        onClick={() => onEdit(row)}
        aria-label={`Edit leadership labels and member since for ${row.name}`}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/5"
      >
        <Pencil className="h-3 w-3" aria-hidden="true" />
        {row.labels.length === 0 ? 'Add label' : 'Edit'}
      </button>
    </div>
  );
}

function MemberDetailsModal({ row, onClose }: { row: RosterRow; onClose: () => void }) {
  const router = useRouter();
  const [labels, setLabels] = useState<string[]>(row.labels);
  const [draft, setDraft] = useState('');
  const [memberSince, setMemberSince] = useState(row.memberSince ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addDraft() {
    const label = draft.replace(/\s+/g, ' ').trim();
    if (!label) return;
    if (labels.some((l) => l.toLowerCase() === label.toLowerCase())) {
      setDraft('');
      return;
    }
    if (labels.length >= 5) {
      setError('Use at most 5 labels.');
      return;
    }
    setLabels([...labels, label.slice(0, 40)]);
    setDraft('');
    setError(null);
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    // Include whatever is still typed in the box.
    const pending = draft.trim() ? [...labels, draft.trim()] : labels;
    try {
      const result = await updateMemberDetails(row.id, {
        labels: pending,
        memberSince: memberSince || null,
      });
      if (result.success) {
        router.refresh();
        onClose();
      } else {
        setError(result.message || 'Could not save.');
      }
    } catch {
      setError('Something went wrong. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Edit ${row.name}`} onClose={() => !saving && onClose()}>
      <label htmlFor="leadership-label" className="block text-sm font-semibold text-gray-700">
        Leadership positions
      </label>
      <p className="mt-0.5 text-xs text-gray-500">
        Shown on their app profile and the website. Type a position and press Enter.
      </p>
      {labels.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {labels.map((label) => (
            <span
              key={label}
              className="inline-flex items-center gap-1 rounded-full bg-accent/25 py-0.5 pl-2.5 pr-1 text-sm font-semibold text-gray-900"
            >
              {label}
              <button
                type="button"
                onClick={() => setLabels(labels.filter((l) => l !== label))}
                aria-label={`Remove ${label}`}
                className="rounded-full px-1 text-gray-500 hover:bg-white hover:text-red-600"
              >
                &times;
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <input
          id="leadership-label"
          type="text"
          value={draft}
          maxLength={40}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addDraft();
            }
          }}
          placeholder="e.g. Vice President"
          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        />
        <button
          type="button"
          onClick={addDraft}
          className="rounded-lg border border-primary/30 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/5"
        >
          Add
        </button>
      </div>

      <label htmlFor="member-since" className="mt-5 block text-sm font-semibold text-gray-700">
        Member since
      </label>
      <p className="mt-0.5 text-xs text-gray-500">
        The date they started with ThinkBiz.
        {!row.memberSince && row.createdOn ? ` Not set yet, so profiles show ${formatSince(row.createdOn)}.` : ''}
      </p>
      <input
        id="member-since"
        type="date"
        value={memberSince}
        onChange={(e) => setMemberSince(e.target.value)}
        className="mt-2 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
      />

      {error && (
        <p className="mt-3 text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-muted disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-secondary disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </button>
      </div>
    </Modal>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Modal } from "@/components/Modal";
import { getDirectMessageCandidates } from "@/app/actions/directory";
import HeadshotImage from "@/components/HeadshotImage";
import type { ChannelMemberOption } from "./types";
import { memberName } from "./types";

type Props = {
  onClose: () => void;
  // Opens (or creates) the DM with the picked member.
  onPick: (memberId: string) => void;
};

// Chat "+" > New direct message: a searchable list of every member you can
// message (blocked pairs are left out on the server).
export function NewDirectMessageModal({ onClose, onPick }: Props) {
  const [members, setMembers] = useState<ChannelMemberOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    getDirectMessageCandidates()
      .then((result) => {
        if (cancelled) return;
        if (result.success) setMembers(result.members);
        else setError(result.message);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load members. Please try again.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!members) return [];
    if (!q) return members;
    return members.filter((m) =>
      `${memberName(m)} ${m.club_label ?? ""}`.toLowerCase().includes(q)
    );
  }, [members, query]);

  return (
    <Modal title="New direct message" onClose={onClose}>
      <div className="relative mb-2">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or club"
          aria-label="Search members"
          autoFocus
          className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm focus:border-primary focus:outline-none"
        />
      </div>
      {error ? (
        <p className="py-2 text-sm text-red-600">{error}</p>
      ) : members === null ? (
        <p className="py-2 text-sm text-gray-500">Loading members…</p>
      ) : matches.length === 0 ? (
        <p className="py-2 text-sm text-gray-500">No matches.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100">
          {matches.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick(m.id)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted"
              >
                <HeadshotImage
                  src={m.member_headshot}
                  alt=""
                  className="h-8 w-8 shrink-0 rounded-full object-cover"
                  fallback={
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary/10 text-xs font-bold text-secondary"
                    >
                      {`${m.first_name?.[0] ?? ""}${m.last_name?.[0] ?? ""}`.toUpperCase() || "?"}
                    </span>
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {memberName(m)}
                  </span>
                  {m.club_label && (
                    <span className="block truncate text-xs text-gray-500">{m.club_label}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

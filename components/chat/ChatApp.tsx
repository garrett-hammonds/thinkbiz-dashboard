"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Hash, Lock, Plus, Compass, ArrowLeft, LogOut, User, Ban, Users, Trash2, MessageCircle } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import {
  createChannel,
  deleteChannel,
  getMyChatChannels,
  notifyChatMessage,
} from "@/app/actions/chat";
import { setDmBlock } from "@/app/actions/chatSafety";
import { openDirectMessage } from "@/app/actions/directory";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { Modal } from "@/components/Modal";
import { useReportChatUnread } from "@/components/nav/chatUnread";
import { MessageList } from "./MessageList";
import { Composer } from "./Composer";
import { ReportMessageModal } from "./ReportMessageModal";
import { ChannelMembersModal } from "./ChannelMembersModal";
import { NewDirectMessageModal } from "./NewDirectMessageModal";
import type { ChatAttachment, ChatChannel, ChatMember, ChatMessage, ChatReaction, Me } from "./types";
import { memberName } from "./types";
import HeadshotImage from "@/components/HeadshotImage";

const PAGE_SIZE = 50;

type Props = {
  me: Me;
  initialChannels: ChatChannel[];
  directory: ChatMember[];
  initialUnread: Record<string, number>;
  // Deep link (e.g. the directory's "Message" button): open this conversation
  // immediately instead of defaulting to the club channel.
  initialActiveId?: string | null;
  // Safety state (see the chat_safety migration): members I've blocked from
  // DMing me, members who've blocked me, and whether a moderator has
  // suspended me from posting.
  initialBlockedIds: string[];
  blockedByIds: string[];
  suspended: boolean;
};

export function ChatApp({
  me,
  initialChannels,
  directory,
  initialUnread,
  initialActiveId,
  initialBlockedIds,
  blockedByIds,
  suspended,
}: Props) {
  const supabase = useMemo(() => createClient(), []);

  const [channels, setChannels] = useState<ChatChannel[]>(initialChannels);
  // Members discovered after load (DM partners from conversations opened while
  // this tab was already up); merged into the directory lookups below.
  const [extraMembers, setExtraMembers] = useState<ChatMember[]>([]);
  const clubChannel = channels.find((c) => c.club_id && c.club_id === me.clubId);
  // Admins get access to every club's channel; list the rest under "All Clubs".
  const otherClubChannels = me.isAdmin
    ? channels.filter((c) => c.club_id && c.club_id !== me.clubId)
    : [];
  const dms = channels.filter((c) => c.is_dm && c.joined);
  const joinedOpen = channels.filter((c) => !c.club_id && !c.is_dm && c.joined);
  const browseable = channels.filter((c) => !c.club_id && !c.is_dm && !c.joined);

  const [activeId, setActiveId] = useState<string | null>(
    initialActiveId ?? clubChannel?.id ?? joinedOpen[0]?.id ?? null
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [unread, setUnread] = useState<Record<string, number>>(initialUnread);
  const [mobileView, setMobileView] = useState<"list" | "chat">(
    initialActiveId ? "chat" : "list"
  );
  const [showBrowse, setShowBrowse] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  // "+" opens a small menu (New direct message, and Create channel for
  // directors/admins); New direct message opens the member picker.
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showNewDm, setShowNewDm] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Open channel whose members dialog is showing.
  const [membersFor, setMembersFor] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reportFor, setReportFor] = useState<ChatMessage | null>(null);
  // Members I've blocked: their messages are hidden from me everywhere in chat
  // (filtered in the queries, the realtime handler and the render below).
  const [blockedIds, setBlockedIds] = useState<Set<string>>(() => new Set(initialBlockedIds));
  const blockedIdsRef = useRef(blockedIds);
  const [blockBusy, setBlockBusy] = useState(false);
  const blockedBy = useMemo(() => new Set(blockedByIds), [blockedByIds]);

  const activeIdRef = useRef(activeId);
  const channelsRef = useRef(channels);
  useEffect(() => {
    activeIdRef.current = activeId;
    channelsRef.current = channels;
  }, [activeId, channels]);

  const directoryMap = useMemo(() => {
    const map = new Map<string, ChatMember>();
    for (const m of directory) map.set(m.id, m);
    for (const m of extraMembers) map.set(m.id, m);
    return map;
  }, [directory, extraMembers]);

  const activeChannel = channels.find((c) => c.id === activeId) ?? null;
  const membersChannel = membersFor ? channels.find((c) => c.id === membersFor) ?? null : null;

  // Directors and admins create channels; a channel's creator (or any admin)
  // manages its members and can delete it. The database enforces the same
  // rules (chat_can_manage_channel).
  const canCreate = me.isAdmin || me.isDirector;
  const canManage = (c: ChatChannel | null) =>
    !!c && !c.club_id && !c.is_dm && (me.isAdmin || c.created_by === me.memberId);
  // Club chats show their roster to everyone in them (read-only: it follows
  // the club). Open channels show members to whoever manages them.
  const canSeeMembers = (c: ChatChannel | null) =>
    canManage(c) || (!!c && !!c.club_id && !c.is_dm && c.joined);

  // Keep the menu badge in step with what this screen shows.
  const reportUnread = useReportChatUnread();
  useEffect(() => {
    reportUnread(Object.values(unread).reduce((sum, n) => sum + (n || 0), 0));
  }, [unread, reportUnread]);

  const markRead = useCallback(
    async (channelId: string) => {
      await supabase.from("chat_channel_members").upsert(
        {
          channel_id: channelId,
          member_id: me.memberId,
          last_read_at: new Date().toISOString(),
        },
        { onConflict: "channel_id,member_id" }
      );
      setUnread((u) => (u[channelId] ? { ...u, [channelId]: 0 } : u));
    },
    [supabase, me.memberId]
  );

  // Messages of a channel, minus blocked members' (left out at the database,
  // so they never reach the browser and pages stay full).
  const messagesQuery = useCallback(
    (channelId: string) => {
      const query = supabase
        .from("chat_messages")
        .select("*, chat_message_reactions(member_id, emoji)")
        .eq("channel_id", channelId);
      const ids = [...blockedIdsRef.current];
      return ids.length ? query.not("member_id", "in", `(${ids.join(",")})`) : query;
    },
    [supabase]
  );

  const loadMessages = useCallback(
    async (channelId: string) => {
      const { data } = await messagesQuery(channelId)
        .order("created_at", { ascending: false })
        .limit(PAGE_SIZE);

      if (activeIdRef.current !== channelId) return;
      const rows = ((data as ChatMessage[]) || []).reverse();
      setMessages(rows);
      setHasMore((data?.length ?? 0) === PAGE_SIZE);
      setLoadingMessages(false);
    },
    [messagesQuery]
  );

  useEffect(() => {
    if (!activeId) return;
    loadMessages(activeId).then(() => markRead(activeId));
  }, [activeId, loadMessages, markRead]);

  const loadEarlier = useCallback(async () => {
    const channelId = activeIdRef.current;
    const oldest = messages[0];
    if (!channelId || !oldest) return;
    setLoadingEarlier(true);
    const { data } = await messagesQuery(channelId)
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);

    const rows = ((data as ChatMessage[]) || []).reverse();
    if (activeIdRef.current === channelId) {
      setMessages((prev) => [...rows, ...prev]);
      setHasMore((data?.length ?? 0) === PAGE_SIZE);
    }
    setLoadingEarlier(false);
  }, [messagesQuery, messages]);

  // Realtime: messages and reactions across all channels we can see (RLS-filtered)
  useEffect(() => {
    const handleMessage = (payload: RealtimePostgresChangesPayload<ChatMessage>) => {
      if (payload.eventType === "INSERT") {
        const msg = { ...(payload.new as ChatMessage), chat_message_reactions: [] };
        // Blocked author: don't show it, count it as unread, or surface it.
        if (blockedIdsRef.current.has(msg.member_id)) return;
        if (msg.channel_id === activeIdRef.current) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (msg.member_id !== me.memberId) markRead(msg.channel_id);
        } else if (msg.member_id !== me.memberId) {
          if (channelsRef.current.some((c) => c.id === msg.channel_id && c.joined)) {
            setUnread((u) => ({ ...u, [msg.channel_id]: (u[msg.channel_id] || 0) + 1 }));
          } else if (!channelsRef.current.some((c) => c.id === msg.channel_id)) {
            // A channel this tab doesn't know yet — someone just opened a new
            // DM with us. Re-fetch the channel list so it appears live.
            void getMyChatChannels()
              .then(({ channels: fresh, dmPartners }) => {
                if (!fresh.some((c) => c.id === msg.channel_id)) return;
                setChannels(fresh);
                if (dmPartners.length > 0) {
                  setExtraMembers((prev) => {
                    const seen = new Set(prev.map((m) => m.id));
                    const added = dmPartners.filter((m) => !seen.has(m.id));
                    return added.length > 0 ? [...prev, ...added] : prev;
                  });
                }
                setUnread((u) => ({
                  ...u,
                  [msg.channel_id]: (u[msg.channel_id] || 0) + 1,
                }));
              })
              .catch(() => {});
          }
        }
      } else if (payload.eventType === "UPDATE") {
        const msg = payload.new as ChatMessage;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id ? { ...m, content: msg.content, edited_at: msg.edited_at } : m
          )
        );
      } else if (payload.eventType === "DELETE") {
        const old = payload.old as Partial<ChatMessage>;
        if (old.id) setMessages((prev) => prev.filter((m) => m.id !== old.id));
      }
    };

    const handleReaction = (
      payload: RealtimePostgresChangesPayload<ChatReaction & { message_id: string }>
    ) => {
      const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as ChatReaction & {
        message_id?: string;
      };
      if (!row?.message_id) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== row.message_id) return m;
          const exists = m.chat_message_reactions.some(
            (r) => r.member_id === row.member_id && r.emoji === row.emoji
          );
          if (payload.eventType === "INSERT" && !exists) {
            return {
              ...m,
              chat_message_reactions: [
                ...m.chat_message_reactions,
                { member_id: row.member_id, emoji: row.emoji },
              ],
            };
          }
          if (payload.eventType === "DELETE" && exists) {
            return {
              ...m,
              chat_message_reactions: m.chat_message_reactions.filter(
                (r) => !(r.member_id === row.member_id && r.emoji === row.emoji)
              ),
            };
          }
          return m;
        })
      );
    };

    const channel = supabase
      .channel("member-chat")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_messages" },
        handleMessage
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_message_reactions" },
        handleReaction
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, me.memberId, markRead]);

  const selectChannel = (id: string) => {
    if (id !== activeIdRef.current) {
      setMessages([]);
      setLoadingMessages(true);
    }
    setActiveId(id);
    setMobileView("chat");
  };

  const handleSend = async (
    content: string,
    attachments: ChatAttachment[],
    mentions: string[]
  ) => {
    if (!activeId) return;
    const { data, error } = await supabase
      .from("chat_messages")
      .insert({
        channel_id: activeId,
        member_id: me.memberId,
        content,
        attachments,
        mentions,
      })
      .select("*, chat_message_reactions(member_id, emoji)")
      .single();

    if (error) throw new Error(error.message);
    const msg = data as ChatMessage;
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    // Trigger push/email notifications server-side. Fire-and-forget: it's
    // best-effort and must never block or fail the send.
    void notifyChatMessage(msg.id).catch(() => {});
  };

  const handleEdit = async (messageId: string, content: string) => {
    const edited_at = new Date().toISOString();
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, content, edited_at } : m)));
    await supabase.from("chat_messages").update({ content, edited_at }).eq("id", messageId);
  };

  const handleDelete = async (messageId: string) => {
    if (!window.confirm("Delete this message?")) return;
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    await supabase.from("chat_messages").delete().eq("id", messageId);
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    const msg = messages.find((m) => m.id === messageId);
    if (!msg) return;
    const mine = msg.chat_message_reactions.some(
      (r) => r.member_id === me.memberId && r.emoji === emoji
    );
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        return mine
          ? {
              ...m,
              chat_message_reactions: m.chat_message_reactions.filter(
                (r) => !(r.member_id === me.memberId && r.emoji === emoji)
              ),
            }
          : {
              ...m,
              chat_message_reactions: [
                ...m.chat_message_reactions,
                { member_id: me.memberId, emoji },
              ],
            };
      })
    );
    if (mine) {
      await supabase
        .from("chat_message_reactions")
        .delete()
        .eq("message_id", messageId)
        .eq("member_id", me.memberId)
        .eq("emoji", emoji);
    } else {
      await supabase
        .from("chat_message_reactions")
        .upsert(
          { message_id: messageId, member_id: me.memberId, emoji },
          { onConflict: "message_id,member_id,emoji" }
        );
    }
  };

  const handleJoin = async (channelId: string) => {
    await supabase.from("chat_channel_members").upsert(
      {
        channel_id: channelId,
        member_id: me.memberId,
        last_read_at: new Date().toISOString(),
      },
      { onConflict: "channel_id,member_id" }
    );
    setChannels((prev) => prev.map((c) => (c.id === channelId ? { ...c, joined: true } : c)));
    setShowBrowse(false);
    selectChannel(channelId);
  };

  const handleLeave = async (channelId: string) => {
    if (!window.confirm("Leave this channel?")) return;
    await supabase
      .from("chat_channel_members")
      .delete()
      .eq("channel_id", channelId)
      .eq("member_id", me.memberId);
    setChannels((prev) => prev.map((c) => (c.id === channelId ? { ...c, joined: false } : c)));
    if (activeIdRef.current === channelId) {
      setMessages([]);
      setLoadingMessages(true);
      setActiveId(clubChannel?.id ?? null);
      setMobileView("list");
    }
  };

  const handleCreate = async (formData: FormData) => {
    setCreating(true);
    setCreateError(null);
    const result = await createChannel(formData);
    setCreating(false);
    if (!result.success || !result.channelId) {
      setCreateError(result.message || "Failed to create channel");
      return;
    }
    const name = (formData.get("name") as string).trim();
    const description = ((formData.get("description") as string) || "").trim() || null;
    setChannels((prev) => [
      ...prev,
      {
        id: result.channelId!,
        name,
        description,
        club_id: null,
        is_dm: false,
        dm_partner_id: null,
        joined: true,
        created_by: me.memberId,
      },
    ]);
    setShowCreate(false);
    selectChannel(result.channelId);
    // Straight on to adding people, the usual next step for a new channel.
    setMembersFor(result.channelId);
  };

  const handleDeleteChannel = async (channel: ChatChannel) => {
    if (
      deleting ||
      !window.confirm(
        `Delete #${channel.name}? This removes the channel and all of its messages for everyone. This can't be undone.`
      )
    ) {
      return;
    }
    setDeleting(true);
    const result = await deleteChannel(channel.id);
    setDeleting(false);
    if (!result.success) {
      window.alert(result.message || "Could not delete the channel. Please try again.");
      return;
    }
    setChannels((prev) => prev.filter((c) => c.id !== channel.id));
    setUnread((u) => {
      if (!(channel.id in u)) return u;
      const next = { ...u };
      delete next[channel.id];
      return next;
    });
    if (activeIdRef.current === channel.id) {
      setMessages([]);
      setLoadingMessages(true);
      setActiveId(clubChannel?.id ?? null);
      setMobileView("list");
    }
  };

  // Members just added through the members dialog: make sure their names and
  // headshots render even if they're outside this viewer's directory.
  const handleMembersAdded = (added: ChatMember[]) => {
    setExtraMembers((prev) => {
      const seen = new Set([...directory.map((m) => m.id), ...prev.map((m) => m.id)]);
      const fresh = added.filter((m) => !seen.has(m.id));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  };

  const dmPartnerId = activeChannel?.is_dm ? activeChannel.dm_partner_id : null;
  const iBlockedPartner = !!dmPartnerId && blockedIds.has(dmPartnerId);
  const partnerBlockedMe = !!dmPartnerId && blockedBy.has(dmPartnerId);

  // Block or unblock a member (from a DM header or a message's actions). A
  // block hides their messages at once; an unblock reloads the open
  // conversation to bring them back, since they were never fetched.
  const setBlock = async (memberId: string, next: boolean) => {
    if (blockBusy || memberId === me.memberId) return;
    const name = memberName(directoryMap.get(memberId));
    if (
      next &&
      !window.confirm(
        `Block ${name}? Their messages will be hidden from you everywhere in chat, neither of you will be able to send direct messages to the other, and ThinkBiz will be notified. You can unblock them anytime from your Profile.`
      )
    ) {
      return;
    }
    setBlockBusy(true);
    const result = await setDmBlock(memberId, next);
    setBlockBusy(false);
    if (!result.success) {
      window.alert(result.message || "Could not update the block. Please try again.");
      return;
    }
    const copy = new Set(blockedIdsRef.current);
    if (next) copy.add(memberId);
    else copy.delete(memberId);
    blockedIdsRef.current = copy;
    setBlockedIds(copy);
    if (!next && activeIdRef.current) void loadMessages(activeIdRef.current);
  };

  // "Send direct message" from a message's actions: switch to the existing
  // DM with that member, or open (create) one and pull it into the list.
  const [dmBusy, setDmBusy] = useState(false);
  const canDirectMessage = (memberId: string) =>
    !suspended &&
    !activeChannel?.is_dm &&
    memberId !== me.memberId &&
    !blockedIds.has(memberId) &&
    !blockedBy.has(memberId);

  const handleDirectMessage = async (
    memberId: string,
    opts: { fromPicker?: boolean } = {}
  ) => {
    if (dmBusy) return;
    // The picker works from anywhere, a DM included; message actions only
    // offer it in channels. Blocks are checked either way (and on the server).
    if (opts.fromPicker ? suspended || memberId === me.memberId : !canDirectMessage(memberId)) {
      return;
    }
    const known = channelsRef.current.find(
      (c) => c.is_dm && c.joined && c.dm_partner_id === memberId
    );
    if (known) {
      selectChannel(known.id);
      return;
    }
    setDmBusy(true);
    try {
      const result = await openDirectMessage(memberId);
      if (!result.success) {
        window.alert(result.message);
        return;
      }
      const { channels: fresh, dmPartners } = await getMyChatChannels();
      setChannels(fresh);
      if (dmPartners.length > 0) {
        setExtraMembers((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const added = dmPartners.filter((m) => !seen.has(m.id));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      }
      channelsRef.current = fresh;
      selectChannel(result.channelId);
    } catch {
      window.alert("Could not open the conversation. Please try again.");
    } finally {
      setDmBusy(false);
    }
  };

  const handleToggleBlock = () => {
    if (dmPartnerId) void setBlock(dmPartnerId, !iBlockedPartner);
  };

  // Belt and braces over the query filter: hides a just-blocked member's
  // messages (and reactions) without a refetch.
  const visibleMessages = useMemo(
    () =>
      blockedIds.size === 0
        ? messages
        : messages
            .filter((m) => !blockedIds.has(m.member_id))
            .map((m) =>
              m.chat_message_reactions.some((r) => blockedIds.has(r.member_id))
                ? {
                    ...m,
                    chat_message_reactions: m.chat_message_reactions.filter(
                      (r) => !blockedIds.has(r.member_id)
                    ),
                  }
                : m
            ),
    [messages, blockedIds]
  );

  const canModerate = !!(
    me.isAdmin ||
    (me.isDirector && activeChannel?.club_id && activeChannel.club_id === me.clubId)
  );

  const unreadBadge = (count: number | undefined) =>
    count ? (
      <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-xs font-bold text-gray-900">
        {count > 99 ? "99+" : count}
      </span>
    ) : null;

  // DM channels get the partner's headshot (or a person glyph) instead of the
  // lock/hash channel icons.
  const channelIcon = (c: ChatChannel) => {
    if (c.is_dm) {
      const partner = c.dm_partner_id ? directoryMap.get(c.dm_partner_id) : undefined;
      return (
        <HeadshotImage
          src={partner?.member_headshot}
          alt=""
          className="h-5 w-5 shrink-0 rounded-full object-cover"
          fallback={<User className="h-4 w-4 shrink-0 opacity-70" />}
        />
      );
    }
    return c.club_id ? (
      <Lock className="h-4 w-4 shrink-0 opacity-70" />
    ) : (
      <Hash className="h-4 w-4 shrink-0 opacity-70" />
    );
  };

  const channelButton = (c: ChatChannel) => (
    <button
      key={c.id}
      onClick={() => selectChannel(c.id)}
      className={`group flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
        c.id === activeId
          ? "bg-primary/10 font-semibold text-primary"
          : "text-gray-700 hover:bg-muted"
      }`}
    >
      {channelIcon(c)}
      <span className="truncate">{c.name}</span>
      {unreadBadge(unread[c.id])}
      {!c.club_id && !c.is_dm && c.joined && (
        <span
          role="button"
          tabIndex={0}
          title="Leave channel"
          onClick={(e) => {
            e.stopPropagation();
            handleLeave(c.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.stopPropagation();
              handleLeave(c.id);
            }
          }}
          className="hidden shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 group-hover:inline-flex"
        >
          <LogOut className="h-3.5 w-3.5" />
        </span>
      )}
    </button>
  );

  return (
    // The two-pane split (and the card chrome) must kick in at the same
    // breakpoint as AppShell's desktop rail (`lg`): below that the app is in
    // mobile mode — including phones/webviews that report a ~980px
    // desktop-fallback viewport — so chat shows one full-width pane at a time.
    <div className="flex w-full flex-1 overflow-hidden bg-white lg:rounded-xl lg:border lg:border-gray-100 lg:shadow-card">
      {/* Sidebar */}
      <aside
        className={`${
          mobileView === "list" ? "flex" : "hidden"
        } w-full flex-col border-r border-gray-100 bg-slate-50 lg:flex lg:w-64 lg:shrink-0`}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <h2 className="text-base font-bold text-foreground">Member Chat</h2>
          {!suspended || canCreate ? (
            <div className="relative">
              <button
                onClick={() => setShowPlusMenu((v) => !v)}
                title="New conversation"
                aria-label="New conversation"
                aria-haspopup="menu"
                aria-expanded={showPlusMenu}
                className="rounded-lg p-1.5 text-primary transition-colors hover:bg-primary/10"
              >
                <Plus className="h-5 w-5" />
              </button>
              {showPlusMenu && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    aria-hidden="true"
                    onClick={() => setShowPlusMenu(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-full z-20 mt-1 w-52 overflow-hidden rounded-lg border border-gray-100 bg-white py-1 shadow-card"
                  >
                    {!suspended && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowNewDm(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted"
                      >
                        <MessageCircle className="h-4 w-4 text-gray-500" aria-hidden="true" />
                        New direct message
                      </button>
                    )}
                    {canCreate && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowCreate(true);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-foreground hover:bg-muted"
                      >
                        <Hash className="h-4 w-4 text-gray-500" aria-hidden="true" />
                        Create a channel
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {clubChannel && (
            <>
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                My Club
              </p>
              {channelButton(clubChannel)}
            </>
          )}

          {dms.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Direct Messages
              </p>
              {dms.map(channelButton)}
            </>
          )}

          {otherClubChannels.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
                All Clubs
              </p>
              {otherClubChannels.map(channelButton)}
            </>
          )}

          <p className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Channels
          </p>
          {joinedOpen.length === 0 && (
            <p className="px-3 py-2 text-sm text-gray-500">No channels joined yet.</p>
          )}
          {joinedOpen.map(channelButton)}

          <button
            onClick={() => setShowBrowse(true)}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-primary transition-colors hover:bg-primary/10"
          >
            <Compass className="h-4 w-4" />
            Browse channels
          </button>
        </div>
      </aside>

      {/* Conversation pane */}
      <section
        className={`${mobileView === "chat" ? "flex" : "hidden"} min-w-0 flex-1 flex-col lg:flex`}
      >
        {activeChannel ? (
          <>
            <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
              <button
                onClick={() => setMobileView("list")}
                className="mr-1 rounded-lg p-1.5 text-gray-500 hover:bg-muted lg:hidden"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              {channelIcon(activeChannel)}
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-foreground">
                  {activeChannel.name}
                </h3>
                {activeChannel.is_dm ? (
                  <p className="truncate text-xs text-gray-500">Direct message</p>
                ) : (
                  activeChannel.description && (
                    <p className="truncate text-xs text-gray-500">{activeChannel.description}</p>
                  )
                )}
              </div>
              {canSeeMembers(activeChannel) && (
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMembersFor(activeChannel.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/10"
                  >
                    <Users className="h-4 w-4" aria-hidden="true" />
                    Members
                  </button>
                  {canManage(activeChannel) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteChannel(activeChannel)}
                      disabled={deleting}
                      title="Delete channel"
                      aria-label="Delete channel"
                      className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              {dmPartnerId && (
                <button
                  type="button"
                  onClick={handleToggleBlock}
                  disabled={blockBusy}
                  className={`ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                    iBlockedPartner
                      ? "text-primary hover:bg-primary/10"
                      : "text-gray-500 hover:bg-red-50 hover:text-red-600"
                  }`}
                >
                  <Ban className="h-4 w-4" aria-hidden="true" />
                  {iBlockedPartner ? "Unblock" : "Block"}
                </button>
              )}
            </div>

            {/* Keyed so a channel switch starts a fresh list (scroll position,
                edit state). The composer below is keyed too; the two keys must
                differ — React matches siblings by key, and giving both the
                bare channel id made it keep every old list in the DOM. */}
            <MessageList
              key={`list-${activeChannel.id}`}
              messages={visibleMessages}
              me={me}
              directoryMap={directoryMap}
              canModerate={canModerate}
              loading={loadingMessages}
              hasMore={hasMore}
              loadingEarlier={loadingEarlier}
              onLoadEarlier={loadEarlier}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onToggleReaction={handleToggleReaction}
              onReport={setReportFor}
              onBlock={(memberId) => void setBlock(memberId, true)}
              canDirectMessage={canDirectMessage}
              onDirectMessage={(memberId) => void handleDirectMessage(memberId)}
            />

            {suspended ? (
              <ComposerNotice>
                A club director or ThinkBiz admin has suspended you from posting in chat. Contact
                your club director if you have questions.
              </ComposerNotice>
            ) : iBlockedPartner ? (
              <ComposerNotice>
                You blocked {activeChannel.name}. Unblock them to send messages here.
              </ComposerNotice>
            ) : partnerBlockedMe ? (
              <ComposerNotice>You can&apos;t send messages in this conversation.</ComposerNotice>
            ) : (
              <Composer
                key={`composer-${activeChannel.id}`}
                directory={directory}
                authUserId={me.authUserId}
                channelName={activeChannel.name}
                draftKey={activeChannel.id}
                onSend={handleSend}
              />
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-gray-500">
            <p>Select a channel to start chatting, or browse channels to join one.</p>
          </div>
        )}
      </section>

      {reportFor && (
        <ReportMessageModal
          message={reportFor}
          authorName={memberName(directoryMap.get(reportFor.member_id))}
          onClose={() => setReportFor(null)}
        />
      )}

      {/* Browse channels modal */}
      {showBrowse && (
        <Modal title="Browse channels" onClose={() => setShowBrowse(false)}>
          {browseable.length === 0 ? (
            <p className="py-4 text-sm text-gray-500">
              No other channels to join right now.
              {canCreate ? " Create one with the + button." : ""}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {browseable.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-3">
                  <Hash className="h-4 w-4 shrink-0 text-gray-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{c.name}</p>
                    {c.description && (
                      <p className="truncate text-xs text-gray-500">{c.description}</p>
                    )}
                  </div>
                  <button
                    onClick={() => handleJoin(c.id)}
                    className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-secondary"
                  >
                    Join
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {membersChannel && (
        <ChannelMembersModal
          channel={membersChannel}
          meId={me.memberId}
          isAdmin={me.isAdmin}
          onClose={() => setMembersFor(null)}
          onAdded={handleMembersAdded}
        />
      )}

      {showNewDm && (
        <NewDirectMessageModal
          onClose={() => setShowNewDm(false)}
          onPick={(memberId) => {
            setShowNewDm(false);
            void handleDirectMessage(memberId, { fromPicker: true });
          }}
        />
      )}

      {/* Create channel modal (directors and admins) */}
      {showCreate && (
        <Modal title="Create a channel" onClose={() => setShowCreate(false)}>
          <form action={handleCreate} className="flex flex-col gap-4">
            <div>
              <label htmlFor="channel-name" className="mb-1 block text-sm font-semibold text-foreground">
                Channel name
              </label>
              <input
                id="channel-name"
                name="name"
                required
                maxLength={60}
                placeholder="e.g. Referrals & Wins"
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="channel-description" className="mb-1 block text-sm font-semibold text-foreground">
                Description <span className="font-normal text-gray-500">(optional)</span>
              </label>
              <input
                id="channel-description"
                name="description"
                maxLength={200}
                placeholder="What is this channel for?"
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            {createError && <p className="text-sm text-red-600">{createError}</p>}
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-secondary disabled:opacity-50"
            >
              {creating ? "Creating…" : "Create channel"}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function ComposerNotice({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-gray-100 bg-slate-50 px-4 py-4 text-center text-sm text-gray-500">
      {children}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  FiArrowLeft,
  FiLink,
  FiLogOut,
  FiMessageSquare,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiUserMinus,
  FiUserPlus,
  FiUsers,
} from 'react-icons/fi';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import { chatIdToNumber, type WaGroup, type WaGroupParticipant } from '@/lib/whatsapp/adminTypes';
import { errorMessage, useWaData, useWaHub } from '@/components/admin/whatsapp/hub';
import {
  ActionMenu,
  Avatar,
  Button,
  Card,
  CopyButton,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  Pill,
  SessionGate,
  SkeletonRows,
  Toggle,
  cx,
  formatDateTime,
  inputClass,
  parsePhones,
  type MenuItem,
} from '@/components/admin/whatsapp/ui';

function participantLabel(id: string): string {
  return id.endsWith('@lid') ? id.replace(/@lid$/, '') : `+${chatIdToNumber(id)}`;
}

// -----------------------------------------------------------------------------
// Dialogs
// -----------------------------------------------------------------------------

function CreateGroupModal({ onClose, onCreated }: { onClose: () => void; onCreated: (groupId: string | null) => void }) {
  const { tr, call } = useWaHub();
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phones = useMemo(() => parsePhones(raw), [raw]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await call<{ group: WaGroup | null }>('groups.create', { name: name.trim(), participants: phones });
      onCreated(result.group?.id ?? null);
    } catch (requestError) {
      setError(errorMessage(requestError));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={tr('New group', 'مجموعة جديدة')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={saving} disabled={!name.trim() || phones.length === 0} onClick={() => void submit()}>
            {tr('Create group', 'إنشاء المجموعة')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field label={tr('Group name', 'اسم المجموعة')}>
          <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={inputClass} autoFocus />
        </Field>
        <Field
          label={tr('Members', 'الأعضاء')}
          hint={phones.length > 0 ? tr(`${phones.length} numbers recognised`, `تم التعرف على ${phones.length} رقم`) : tr('Phone numbers with country code, one per line or separated by commas.', 'أرقام الهواتف مع رمز الدولة، رقم في كل سطر أو مفصولة بفواصل.')}
        >
          <textarea value={raw} onChange={(event) => setRaw(event.target.value)} rows={5} dir="ltr" placeholder={'96890000000\n96891111111'} className={cx(inputClass, 'font-mono')} />
        </Field>
      </div>
    </Modal>
  );
}

function JoinGroupModal({ onClose, onJoined }: { onClose: () => void; onJoined: () => void }) {
  const { tr, call } = useWaHub();
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await call('groups.join', { code: code.trim() });
      onJoined();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('Join with invite link', 'الانضمام برابط دعوة')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={saving} disabled={!code.trim()} onClick={() => void submit()}>
            {tr('Join group', 'انضمام')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field label={tr('Invite link or code', 'رابط أو رمز الدعوة')}>
          <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="https://chat.whatsapp.com/…" dir="ltr" className={inputClass} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function AddMembersModal({ groupId, onClose, onAdded }: { groupId: string; onClose: () => void; onAdded: () => void }) {
  const { tr, call } = useWaHub();
  const [raw, setRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phones = useMemo(() => parsePhones(raw), [raw]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await call('groups.addParticipants', { groupId, participants: phones });
      onAdded();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('Add members', 'إضافة أعضاء')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={saving} disabled={phones.length === 0} onClick={() => void submit()}>
            {phones.length > 0 ? tr(`Add ${phones.length}`, `إضافة ${phones.length}`) : tr('Add', 'إضافة')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field label={tr('Phone numbers', 'أرقام الهواتف')} hint={tr('People whose privacy settings block group invites are skipped by WhatsApp.', 'يتجاوز واتساب من تمنع إعدادات خصوصيتهم الإضافة للمجموعات.')}>
          <textarea value={raw} onChange={(event) => setRaw(event.target.value)} rows={5} dir="ltr" placeholder={'96890000000\n96891111111'} className={cx(inputClass, 'font-mono')} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Group details
// -----------------------------------------------------------------------------

function GroupDetails({ group, myId, onBack, onChanged, onLeft }: { group: WaGroup; myId: string | null; onBack: () => void; onChanged: () => void; onLeft: () => void }) {
  const { tr, call, locale } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const [subject, setSubject] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [saving, setSaving] = useState(false);
  const [busyMember, setBusyMember] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [invite, setInvite] = useState<{ link: string } | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [security, setSecurity] = useState({ info: group.infoAdminsOnly, messages: group.messagesAdminsOnly });

  const fail = (error: unknown) => toast({ tone: 'error', title: tr('WhatsApp refused the action', 'رفض واتساب الإجراء'), message: errorMessage(error), durationMs: 7000 });

  const myNumber = myId ? chatIdToNumber(myId) : null;
  const me = myNumber ? group.participants.find((participant) => chatIdToNumber(participant.id) === myNumber) : undefined;
  // Without a match (LID-only member lists) assume admin and let WhatsApp decide.
  const iAmAdmin = me ? me.role !== 'member' : true;

  const dirty = subject.trim() !== group.name || description !== group.description;

  const saveInfo = async () => {
    setSaving(true);
    try {
      if (subject.trim() && subject.trim() !== group.name) await call('groups.setSubject', { groupId: group.id, subject: subject.trim() });
      if (description !== group.description) await call('groups.setDescription', { groupId: group.id, description });
      toast({ tone: 'success', message: tr('Group details saved.', 'تم حفظ تفاصيل المجموعة.') });
      onChanged();
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  };

  const changeSecurity = async (key: 'info' | 'messages', next: boolean) => {
    const previous = security;
    setSecurity({ ...security, [key]: next });
    try {
      await call('groups.setSecurity', { groupId: group.id, ...(key === 'info' ? { infoAdminsOnly: next } : { messagesAdminsOnly: next }) });
      onChanged();
    } catch (error) {
      setSecurity(previous);
      fail(error);
    }
  };

  const memberAction = async (action: 'promote' | 'demote' | 'removeParticipants', participant: WaGroupParticipant) => {
    if (action === 'removeParticipants') {
      const ok = await confirm({
        title: tr(`Remove ${participantLabel(participant.id)}?`, `إزالة ${participantLabel(participant.id)}؟`),
        message: tr(`They are removed from "${group.name}".`, `ستتم إزالته من "${group.name}".`),
        confirmLabel: tr('Remove', 'إزالة'),
        cancelLabel: tr('Cancel', 'إلغاء'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusyMember(participant.id);
    try {
      await call(`groups.${action}`, { groupId: group.id, participants: [participant.id] });
      toast({
        tone: 'success',
        message: action === 'promote' ? tr('Made group admin.', 'تمت الترقية إلى مشرف.') : action === 'demote' ? tr('Admin rights removed.', 'تمت إزالة صلاحيات المشرف.') : tr('Member removed.', 'تمت إزالة العضو.'),
      });
      onChanged();
    } catch (error) {
      fail(error);
    } finally {
      setBusyMember(null);
    }
  };

  const loadInvite = async (revoke: boolean) => {
    if (revoke) {
      const ok = await confirm({
        title: tr('Reset the invite link?', 'إعادة تعيين رابط الدعوة؟'),
        message: tr('The current link stops working for everyone who has it.', 'سيتوقف الرابط الحالي عن العمل لدى كل من يملكه.'),
        confirmLabel: tr('Reset link', 'إعادة التعيين'),
        cancelLabel: tr('Cancel', 'إلغاء'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setInviteBusy(true);
    try {
      if (revoke) await call('groups.revokeInvite', { groupId: group.id });
      const result = await call<{ link: string }>('groups.inviteCode', { groupId: group.id });
      if (result.link) setInvite({ link: result.link });
      else toast({ tone: 'error', message: tr('WhatsApp returned no invite link.', 'لم يُرجع واتساب رابط دعوة.') });
    } catch (error) {
      fail(error);
    } finally {
      setInviteBusy(false);
    }
  };

  const leave = async () => {
    const ok = await confirm({
      title: tr(`Leave "${group.name}"?`, `مغادرة "${group.name}"؟`),
      message: tr('This WhatsApp account stops receiving the group messages.', 'سيتوقف حساب واتساب هذا عن استقبال رسائل المجموعة.'),
      confirmLabel: tr('Leave group', 'مغادرة'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await call('groups.leave', { groupId: group.id });
      toast({ tone: 'success', message: tr('You left the group.', 'غادرت المجموعة.') });
      onLeft();
    } catch (error) {
      fail(error);
    }
  };

  const members = useMemo(() => {
    const term = memberSearch.replace(/\D/g, '');
    const order = { superadmin: 0, admin: 1, member: 2 } as const;
    return group.participants
      .filter((participant) => !term || participant.id.includes(term))
      .sort((a, b) => order[a.role] - order[b.role] || a.id.localeCompare(b.id));
  }, [group.participants, memberSearch]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-[color:var(--border)] px-4 py-3">
        <IconButton label={tr('Back to groups', 'العودة للمجموعات')} onClick={onBack} className="lg:hidden">
          <FiArrowLeft className="size-5 rtl:rotate-180" />
        </IconButton>
        <Avatar name={group.name} size={44} group />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-[color:var(--text)]">{group.name}</p>
          <p className="text-xs text-[color:var(--text-muted)]">
            {tr(`${group.participants.length} members`, `${group.participants.length} عضو`)}
            {group.createdAt ? ` · ${tr('created', 'أُنشئت')} ${formatDateTime(group.createdAt, locale)}` : ''}
          </p>
        </div>
        <Link
          href={`/${locale}/admin/whatsapp/chats?chat=${encodeURIComponent(group.id)}`}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[color:var(--primary)] px-4 text-sm font-semibold text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary-hover)]"
        >
          <FiMessageSquare className="size-4" aria-hidden="true" />
          {tr('Open chat', 'فتح المحادثة')}
        </Link>
        <Button variant="ghost" icon={<FiLogOut className="size-4" />} onClick={() => void leave()}>
          {tr('Leave', 'مغادرة')}
        </Button>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-5">
        <section className="space-y-3">
          <Field label={tr('Group name', 'اسم المجموعة')}>
            <input value={subject} maxLength={100} disabled={!iAmAdmin && security.info === true} onChange={(event) => setSubject(event.target.value)} className={inputClass} />
          </Field>
          <Field label={tr('Description', 'الوصف')}>
            <textarea value={description} maxLength={2048} rows={3} disabled={!iAmAdmin && security.info === true} onChange={(event) => setDescription(event.target.value)} dir="auto" className={inputClass} />
          </Field>
          {dirty ? (
            <div className="flex gap-2">
              <Button variant="primary" loading={saving} disabled={!subject.trim()} onClick={() => void saveInfo()}>
                {tr('Save changes', 'حفظ التغييرات')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setSubject(group.name);
                  setDescription(group.description);
                }}
              >
                {tr('Discard', 'تجاهل')}
              </Button>
            </div>
          ) : null}
        </section>

        <section className="space-y-3 rounded-xl border border-[color:var(--border)] p-4">
          <h3 className="text-sm font-semibold text-[color:var(--text)]">{tr('Invite link', 'رابط الدعوة')}</h3>
          {invite ? (
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-[color:var(--muted)] px-3 py-2 text-xs text-[color:var(--text)]" dir="ltr">{invite.link}</code>
              <CopyButton value={invite.link} label={tr('Copy', 'نسخ')} copiedLabel={tr('Copied', 'تم النسخ')} />
              <Button size="sm" variant="ghost" loading={inviteBusy} onClick={() => void loadInvite(true)}>
                {tr('Reset link', 'إعادة تعيين الرابط')}
              </Button>
            </div>
          ) : (
            <Button icon={<FiLink className="size-4" />} loading={inviteBusy} onClick={() => void loadInvite(false)}>
              {tr('Show invite link', 'عرض رابط الدعوة')}
            </Button>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-[color:var(--border)] p-4">
          <h3 className="text-sm font-semibold text-[color:var(--text)]">{tr('Permissions', 'الصلاحيات')}</h3>
          <Toggle
            checked={security.messages === true}
            disabled={!iAmAdmin}
            onChange={(next) => void changeSecurity('messages', next)}
            label={tr('Only admins can send messages', 'المشرفون فقط يرسلون الرسائل')}
            description={tr('Turns the group into an announcement group.', 'يحوّل المجموعة إلى مجموعة إعلانات.')}
          />
          <Toggle
            checked={security.info === true}
            disabled={!iAmAdmin}
            onChange={(next) => void changeSecurity('info', next)}
            label={tr('Only admins can edit group info', 'المشرفون فقط يعدّلون بيانات المجموعة')}
          />
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[color:var(--text)]">
              {tr('Members', 'الأعضاء')} <span className="font-normal text-[color:var(--text-subtle)]">{group.participants.length}</span>
            </h3>
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder={tr('Find by number', 'ابحث بالرقم')}
                aria-label={tr('Find a member by number', 'ابحث عن عضو بالرقم')}
                dir="ltr"
                className={cx(inputClass, 'w-44 py-1.5')}
              />
              <Button size="sm" variant="primary" icon={<FiUserPlus className="size-3.5" />} disabled={!iAmAdmin} onClick={() => setAdding(true)}>
                {tr('Add', 'إضافة')}
              </Button>
            </div>
          </div>
          {members.length === 0 ? (
            <p className="py-4 text-center text-sm text-[color:var(--text-muted)]">{tr('No members match.', 'لا يوجد أعضاء مطابقون.')}</p>
          ) : (
            <ul className="divide-y divide-[color:var(--border)] rounded-xl border border-[color:var(--border)]">
              {members.map((participant) => {
                const isMe = myNumber !== null && chatIdToNumber(participant.id) === myNumber;
                const items: MenuItem[] =
                  !iAmAdmin || isMe || participant.role === 'superadmin'
                    ? []
                    : [
                        participant.role === 'admin'
                          ? { label: tr('Remove admin rights', 'إزالة صلاحيات المشرف'), icon: <FiShield />, onSelect: () => void memberAction('demote', participant) }
                          : { label: tr('Make group admin', 'ترقية إلى مشرف'), icon: <FiShield />, onSelect: () => void memberAction('promote', participant) },
                        { label: tr('Remove from group', 'إزالة من المجموعة'), icon: <FiUserMinus />, onSelect: () => void memberAction('removeParticipants', participant), tone: 'danger' },
                      ];
                return (
                  <li key={participant.id} className={cx('flex items-center gap-3 px-3 py-2', busyMember === participant.id && 'opacity-50')}>
                    <Avatar name={participantLabel(participant.id)} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm text-[color:var(--text)]" dir="ltr">
                      {participantLabel(participant.id)}
                    </span>
                    {isMe ? <Pill tone="blue">{tr('You', 'أنت')}</Pill> : null}
                    {participant.role === 'superadmin' ? <Pill tone="violet">{tr('Owner', 'المالك')}</Pill> : participant.role === 'admin' ? <Pill tone="green">{tr('Admin', 'مشرف')}</Pill> : null}
                    <ActionMenu label={tr('Member actions', 'إجراءات العضو')} items={items} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {adding ? (
        <AddMembersModal
          groupId={group.id}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            toast({ tone: 'success', message: tr('Members added.', 'تمت إضافة الأعضاء.') });
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Page
// -----------------------------------------------------------------------------

function Groups() {
  const { tr, call, session, activeSession } = useWaHub();
  const { toast } = useAppFeedback();
  const groups = useWaData(`groups:${session}`, () => call<WaGroup[]>('groups.list'));
  const [selected, setSelected] = useState<{ session: string; id: string } | null>(null);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<'create' | 'join' | null>(null);

  const selectedId = selected && selected.session === session ? selected.id : null;
  const list = groups.data;
  const active = selectedId ? list?.find((group) => group.id === selectedId) ?? null : null;

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (list ?? []).filter((group) => !term || group.name.toLowerCase().includes(term));
  }, [list, search]);

  const refresh = async () => {
    // Ask WAHA to re-read groups from WhatsApp; older servers lack this, a plain reload still helps.
    await call('groups.refresh').catch(() => undefined);
    groups.reload();
  };

  return (
    <Card className="overflow-hidden">
      <div className="grid h-[calc(100dvh-21rem)] min-h-[26rem] lg:h-[calc(100dvh-17.5rem)] lg:min-h-[32rem] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        <div className={cx('flex min-h-0 flex-col border-[color:var(--border)] lg:border-e', active ? 'hidden lg:flex' : 'flex')}>
          <div className="space-y-2.5 border-b border-[color:var(--border)] p-3">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <FiSearch className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[color:var(--text-subtle)]" aria-hidden="true" />
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr('Search groups', 'ابحث في المجموعات')} aria-label={tr('Search groups', 'ابحث في المجموعات')} className={cx(inputClass, 'ps-9')} />
              </div>
              <IconButton label={tr('Refresh from WhatsApp', 'تحديث من واتساب')} onClick={() => void refresh()}>
                <FiRefreshCw className={cx('size-4', (groups.loading || groups.refreshing) && 'animate-spin')} />
              </IconButton>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" icon={<FiPlus className="size-3.5" />} onClick={() => setDialog('create')} className="flex-1">
                {tr('New group', 'مجموعة جديدة')}
              </Button>
              <Button size="sm" icon={<FiLink className="size-3.5" />} onClick={() => setDialog('join')} className="flex-1">
                {tr('Join by link', 'انضمام برابط')}
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {groups.error && !list ? (
              <div className="p-3">
                <ErrorNote message={groups.error} onRetry={groups.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
              </div>
            ) : list === null ? (
              <SkeletonRows count={7} />
            ) : visible.length === 0 ? (
              <EmptyState icon={<FiUsers />} title={list.length === 0 ? tr('No groups yet', 'لا توجد مجموعات بعد') : tr('Nothing matches', 'لا توجد نتائج')} />
            ) : (
              <ul className="p-1.5">
                {visible.map((group) => (
                  <li key={group.id}>
                    <button
                      type="button"
                      onClick={() => setSelected({ session, id: group.id })}
                      aria-current={group.id === selectedId ? 'true' : undefined}
                      className={cx(
                        'flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-start outline-none transition focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]',
                        group.id === selectedId ? 'bg-[color:var(--muted)]' : 'hover:bg-[color:var(--muted)]/60'
                      )}
                    >
                      <Avatar name={group.name} size={44} group />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[color:var(--text)]">{group.name}</span>
                        <span className="block text-xs text-[color:var(--text-muted)]">{tr(`${group.participants.length} members`, `${group.participants.length} عضو`)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className={cx('min-h-0', active ? 'block' : 'hidden lg:block')}>
          {active ? (
            <GroupDetails
              key={`${session}:${active.id}:${active.name}:${active.description}`}
              group={active}
              myId={activeSession?.me?.id ?? null}
              onBack={() => setSelected(null)}
              onChanged={groups.reload}
              onLeft={() => {
                setSelected(null);
                groups.reload();
              }}
            />
          ) : list === null && !groups.error ? (
            <LoadingBlock label={tr('Loading groups…', 'جارٍ تحميل المجموعات…')} />
          ) : (
            <div className="flex h-full items-center justify-center">
              <EmptyState icon={<FiUsers />} title={tr('Pick a group', 'اختر مجموعة')} description={tr('Manage members, permissions and the invite link, or create a new group.', 'أدر الأعضاء والصلاحيات ورابط الدعوة، أو أنشئ مجموعة جديدة.')} />
            </div>
          )}
        </div>
      </div>

      {dialog === 'create' ? (
        <CreateGroupModal
          onClose={() => setDialog(null)}
          onCreated={(groupId) => {
            setDialog(null);
            toast({ tone: 'success', message: tr('Group created.', 'تم إنشاء المجموعة.') });
            if (groupId) setSelected({ session, id: groupId });
            groups.reload();
          }}
        />
      ) : null}
      {dialog === 'join' ? (
        <JoinGroupModal
          onClose={() => setDialog(null)}
          onJoined={() => {
            setDialog(null);
            toast({ tone: 'success', message: tr('Joined the group.', 'تم الانضمام للمجموعة.') });
            groups.reload();
          }}
        />
      ) : null}
    </Card>
  );
}

export default function GroupsView() {
  return (
    <SessionGate>
      <Groups />
    </SessionGate>
  );
}

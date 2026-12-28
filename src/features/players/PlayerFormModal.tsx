import { useState, type FormEvent } from 'react';
import { BSM_LEVELS, BSM_POSITIONS, isMixGenderAllowed, normalizeGenderForLevel } from '@/js/shared/config/constants.js';
import { audit, now, txPut, uuid } from '@/js/shared/db/index.js';
import type { Player } from '@/types';

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[38px] rounded-[7px] border border-border-subtle bg-elevated px-3 py-[7px] text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';
const LABEL_CLS = 'block text-xs font-semibold text-slate-300 mb-1.5';
const GROUP_CLS = 'mb-3.5';

interface PlayerFormModalProps {
  player?: Player | null;
  onSaved: (name: string, isEdit: boolean) => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

export function PlayerFormModal({ player, onSaved, onCancel, onError }: PlayerFormModalProps) {
  const [name, setName] = useState(player?.name || '');
  const [position, setPosition] = useState(String(player?.position || ''));
  const [height, setHeight] = useState(String(player?.height || ''));
  const [dob, setDob] = useState(String(player?.dob || ''));
  const [dominantHand, setDominantHand] = useState(String(player?.dominant_hand || ''));
  const [level, setLevel] = useState(String(player?.level || ''));
  const [gender, setGender] = useState(String(player?.gender || ''));
  const [notes, setNotes] = useState(String(player?.notes || ''));
  const [saving, setSaving] = useState(false);

  const handleLevelChange = (nextLevel: string) => {
    setLevel(nextLevel);
    setGender(prev => normalizeGenderForLevel(nextLevel, prev, 'Putra'));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      onError('Player name is required');
      return;
    }
    setSaving(true);
    try {
      const id = player?.id || uuid();
      const isEdit = Boolean(player?.id);
      await txPut('players', {
        id,
        name: trimmed,
        number: player?.number ?? null,
        position: position || null,
        height: height || null,
        dob: dob || null,
        dominant_hand: dominantHand || null,
        gender: gender || null,
        level: level || null,
        notes: notes.trim() || null,
        status: player?.status || 'active',
        created_at: player?.created_at || now(),
        updated_at: now(),
      });
      await audit('player', id, isEdit ? 'update' : 'create', { name: trimmed });
      onSaved(trimmed, isEdit);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save player');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={e => { void handleSubmit(e); }}>
      <div className={GROUP_CLS}>
        <label className={LABEL_CLS} htmlFor="p-name">Full Name *</label>
        <input
          className={FIELD_CLS}
          id="p-name"
          placeholder="Full player name"
          value={name}
          onChange={e => setName(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-pos">Position</label>
          <select className={FIELD_CLS} id="p-pos" value={position} onChange={e => setPosition(e.target.value)}>
            <option value="">Select…</option>
            {BSM_POSITIONS.map(pos => (
              <option key={pos} value={pos}>{pos}</option>
            ))}
          </select>
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-height">Height (cm)</label>
          <input
            className={FIELD_CLS}
            id="p-height"
            placeholder="e.g. 185"
            value={height}
            onChange={e => setHeight(e.target.value)}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-dob">Date of Birth</label>
          <input className={FIELD_CLS} id="p-dob" type="date" value={dob} onChange={e => setDob(e.target.value)} />
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-hand">Dominant Hand</label>
          <select className={FIELD_CLS} id="p-hand" value={dominantHand} onChange={e => setDominantHand(e.target.value)}>
            <option value="">Select…</option>
            <option value="Right">Right</option>
            <option value="Left">Left</option>
            <option value="Both">Both</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-gender">Gender</label>
          <select className={FIELD_CLS} id="p-gender" value={gender} onChange={e => setGender(e.target.value)}>
            <option value="">Select…</option>
            <option value="Putra">Putra</option>
            <option value="Putri">Putri</option>
            {isMixGenderAllowed(level) && <option value="MIX">MIX</option>}
          </select>
        </div>
        <div className={GROUP_CLS}>
          <label className={LABEL_CLS} htmlFor="p-level">Level</label>
          <select className={FIELD_CLS} id="p-level" value={level} onChange={e => handleLevelChange(e.target.value)}>
            <option value="">Select…</option>
            {BSM_LEVELS.map(lv => (
              <option key={lv} value={lv}>{lv}</option>
            ))}
          </select>
        </div>
      </div>
      <div className={GROUP_CLS}>
        <label className={LABEL_CLS} htmlFor="p-notes">Coach Notes</label>
        <textarea
          className={`${FIELD_CLS} min-h-[84px] resize-y`}
          id="p-notes"
          placeholder="Optional notes…"
          value={notes}
          onChange={e => setNotes(e.target.value)}
        />
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-elevated px-3.5 py-2 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 sm:min-h-0 sm:flex-none"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-brand px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 sm:min-h-0 sm:flex-none"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

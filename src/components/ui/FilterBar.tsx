import { formatGenderLabel, isMixGenderAllowed } from '@/shared/config/constants.js';
import type { ClubAgeGroup, FilterScope, Gender, Level } from '@/types';

const FIELD_CLS =
  'w-full min-h-[44px] sm:min-h-[36px] h-9 rounded-[10px] border border-border-subtle bg-elevated px-3 py-1.5 text-base sm:text-[13px] text-slate-100 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/25';

export interface FilterBarOptions {
  years: string[];
  competitions: string[];
  levels: string[];
  ageGroups: string[];
  genders: string[];
  teams?: string[];
}

interface FilterBarProps {
  scope: FilterScope;
  options: FilterBarOptions;
  onChange: <K extends keyof FilterScope>(field: K, value: FilterScope[K]) => void;
  showTeam?: boolean;
  teamPlaceholder?: string;
}

function genderLabel(value: string) {
  return formatGenderLabel(value);
}

export function FilterBar({
  scope,
  options,
  onChange,
  showTeam = true,
  teamPlaceholder = 'Select Team…',
}: FilterBarProps) {
  const isClub = scope.level === 'Club';
  const isLevelLocked = Boolean(scope.team) && options.levels.length === 1;
  const colClass = isClub
    ? (showTeam ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5')
    : (showTeam ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4');

  return (
    <div className={`mt-3 grid gap-2.5 border-t border-border-subtle/80 pt-3 sm:gap-3 ${colClass}`}>
      <label className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Year</span>
        <select
          className={FIELD_CLS}
          value={scope.year}
          onChange={e => onChange('year', e.target.value)}
        >
          <option value="">All Years</option>
          {options.years.map(y => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Competition</span>
        <select
          className={FIELD_CLS}
          value={scope.competition}
          onChange={e => onChange('competition', e.target.value)}
        >
          <option value="">All Competitions</option>
          {options.competitions.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Level</span>
        <select
          className={`${FIELD_CLS} disabled:cursor-not-allowed disabled:opacity-75`}
          value={scope.level}
          disabled={isLevelLocked}
          title={isLevelLocked ? 'Fixed level for the selected team' : undefined}
          onChange={e => onChange('level', e.target.value as Level | '')}
        >
          {!isLevelLocked && <option value="">All Levels</option>}
          {options.levels.map(lv => (
            <option key={lv} value={lv}>{lv}</option>
          ))}
        </select>
      </label>

      {isClub && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Age Group</span>
          <select
            className={FIELD_CLS}
            value={scope.ageGroup}
            onChange={e => onChange('ageGroup', e.target.value as ClubAgeGroup | '')}
          >
            <option value="">All U8–U18</option>
            {options.ageGroups.map(age => (
              <option key={age} value={age}>{age}</option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Gender</span>
        <select
          className={FIELD_CLS}
          value={scope.gender}
          onChange={e => onChange('gender', e.target.value as Gender | '')}
        >
          <option value="">All Genders</option>
          {options.genders.map(g => (
            <option key={g} value={g}>{genderLabel(g)}</option>
          ))}
          {isMixGenderAllowed(scope.level) && !options.genders.includes('MIX') && (
            <option value="MIX">MIX</option>
          )}
        </select>
      </label>

      {showTeam && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold tracking-wider text-brand-light uppercase">Team</span>
          <select
            className={FIELD_CLS}
            value={scope.team || ''}
            onChange={e => onChange('team', e.target.value)}
          >
            <option value="">{teamPlaceholder}</option>
            {(options.teams || []).map(tm => (
              <option key={tm} value={tm}>{tm}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

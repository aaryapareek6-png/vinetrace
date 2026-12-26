// "Entering old records": shared by the banner, Home and the app shell.
import { useEffect, useState } from 'react';
import { getPastDay, onClockChange, setPastDay } from './clock';
import { getSetting, setSetting } from './db';

const KEY = 'clock.pastDay';

/** On app start: pick up where the phone was (cleared again on log-out). */
export async function loadPastDay(): Promise<void> {
  setPastDay(await getSetting<string | null>(KEY, null));
}

export async function startOldRecords(day: string): Promise<void> {
  setPastDay(day);
  await setSetting(KEY, day);
}

export async function stopOldRecords(): Promise<void> {
  setPastDay(null);
  await setSetting(KEY, null);
}

/** The chosen day while entering old records, else null; re-renders on change. */
export function useOldRecords(): string | null {
  const [day, setDay] = useState(getPastDay());
  useEffect(() => onClockChange(() => setDay(getPastDay())), []);
  return day;
}

'use client';

/** "Just now", "5m ago", "3h ago", "2d ago", a date after 7 days. */
export const age = (_iso: string | null): string => '';
/** "now", "5m", "3h", "2d". */
export const shortAge = (_iso: string | null): string => '';
/** "Today", "Yesterday", "28 December", by the reader's calendar day. */
export const day = (_iso: string): string => '';
export const number = (n: number): string => String(n);
export const languageName = (code: string): string => code;
export const countryName = (alpha3: string): string => alpha3;
export const flag = (_alpha3: string): string => '';
/** One shared ticking clock, every 60 s unless told. */
export const useNow = (_everyMs?: number): number => 0;

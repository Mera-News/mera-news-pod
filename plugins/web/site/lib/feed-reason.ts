/** Why a publication could not be fetched, as one sentence. `status` and `reason` are the news server's. `byItself`: it fetches again without being asked. */
export const feedReason = (_status: string, _reason: string | null, _byItself: boolean): string => '';

export const AUTO_BACKUP_KEEP = 5;

export interface AutoBackupState {
	on: boolean;
	folder: string | null;
	/** Time of the last copy. */
	lastAt: number | null;
	/** Why the last attempt did not work. */
	problem: string | null;
}

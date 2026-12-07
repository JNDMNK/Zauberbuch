/** Einrichtungs-Assistent (Admin, nach der Installation) */
export interface SetupStatusDto {
  /** Assistent abgeschlossen oder übersprungen */
  done: boolean;
  /** der Admin nutzt noch das Passwort aus ADMIN_PASSWORD */
  initialPassword: boolean;
  /** Benutzer ohne Admin-Rolle */
  users: number;
  stories: number;
  mail: boolean;
  autoBackup: boolean;
  remoteBackup: boolean;
}

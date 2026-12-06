export type LicenseTier = 'pro' | 'team';
export type LicenseState = 'free' | 'active' | 'expired' | 'moved' | 'invalid' | 'clock-rollback';

export interface LicensePayload {
  email: string;
  tier: LicenseTier;
  issued: string;
  expires: string | null;
  machine?: string;
  maxTransfers?: number;
}

export interface LicenseStatus {
  state: LicenseState;
  tier: LicenseTier | null;
  email: string | null;
  issued: string | null;
  expires: string | null;
  machineBound: boolean;
  fingerprint: string | null;
  message: string;
  checkedAt: number | null;
}

export interface LicenseApi {
  status(): Promise<LicenseStatus>;
  activate(key: string): Promise<LicenseStatus>;
  deactivate(): Promise<LicenseStatus>;
}

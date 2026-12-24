/** One account for each kind of person. Local test data only. */
export const PASSWORD = "Passw0rd123";
export const TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

export type Role = "student" | "guardian" | "tutor" | "both" | "analyst" | "support" | "admin" | "super" | "everything" | "leaver" | "pauser" | "careful";
export const ACCOUNTS: Record<Role, { name: string; student?: boolean; guardian?: boolean; tutor?: boolean; admin?: "super" | "admin" | "analyst" | "support" }> = {
  student: { name: "Ada Student", student: true },
  guardian: { name: "Grace Guardian", student: true, guardian: true },
  tutor: { name: "Tunde Tutor", tutor: true },
  both: { name: "Bola Both", student: true, tutor: true },
  analyst: { name: "Ann Analyst", admin: "analyst" },
  support: { name: "Sam Support", admin: "support" },
  admin: { name: "Amaka Admin", admin: "admin" },
  super: { name: "Sola Super", admin: "super" },
  leaver: { name: "Lara Leaver", student: true },
  pauser: { name: "Paul Pauser", student: true },
  careful: { name: "Cara Careful", student: true },
  everything: { name: "Efe Everything", student: true, tutor: true, admin: "super" },
};
export const emailOf = (role: Role) => `${role}@e2e.local`;
export const tokenOf = (role: Role) => `e2e-session-${role}`;

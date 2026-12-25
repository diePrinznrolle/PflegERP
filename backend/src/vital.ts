function numberValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function vitalFlags(row: Record<string, unknown>): string[] {
  const flags: string[] = [];
  const systolic = numberValue(row.blood_pressure_systolic);
  const diastolic = numberValue(row.blood_pressure_diastolic);
  const pulse = numberValue(row.pulse);
  const temperature = numberValue(row.temperature);
  if (systolic !== null && (systolic < 90 || systolic >= 180)) flags.push('Blutdruck systolisch auffällig');
  if (diastolic !== null && (diastolic < 60 || diastolic >= 110)) flags.push('Blutdruck diastolisch auffällig');
  if (pulse !== null && (pulse < 50 || pulse > 120)) flags.push('Puls auffällig');
  if (temperature !== null && (temperature < 35 || temperature > 38.5)) flags.push('Temperatur auffällig');
  return flags;
}

export function withVitalFlags<T extends Record<string, unknown>>(row: T): T & { flags: string[] } {
  return { ...row, flags: vitalFlags(row) };
}

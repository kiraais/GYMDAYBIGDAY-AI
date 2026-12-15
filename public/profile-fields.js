export function missingProfileFields(account) {
  const preferences = account?.workout_preferences;
  return [
    ['display name', account?.display_name],
    ['adult age', account?.age_years >= 18],
    ['height', account?.height_cm],
    ['weight', account?.weight_kg],
    ['exercise experience', account?.experience_level],
    ['fitness objective', preferences?.objective],
    ['equipment selection', Array.isArray(preferences?.equipment)],
    ['weekly workout frequency', preferences?.frequency],
    ['preferred session duration', preferences?.minutes],
  ].filter(([, value]) => !value).map(([label]) => label);
}

export function recommendationPredatesProfile(record, account) {
  if (!record || !account?.updated_at) return false;
  const savedRevision = record.content?.profile_updated_at;
  return savedRevision ? Date.parse(savedRevision) !== Date.parse(account.updated_at) :
    Date.parse(account.updated_at) > Date.parse(record.generated_at);
}
export const MIN_PROFILE_HEIGHT_CM = 121.92;
export const MIN_PROFILE_WEIGHT_KG = 50;

export function heightParts(heightCm = MIN_PROFILE_HEIGHT_CM) {
  const totalInches = Math.round((heightCm ?? MIN_PROFILE_HEIGHT_CM) / 2.54 * 1000) / 1000;
  const feet = Math.floor(totalInches / 12);
  return { feet, inches: Number((totalInches - feet * 12).toFixed(3)) };
}

export function heightInCentimeters(feet, inches) {
  return Number(((feet * 12 + inches) * 2.54).toFixed(2));
}

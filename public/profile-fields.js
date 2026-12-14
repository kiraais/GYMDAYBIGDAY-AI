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

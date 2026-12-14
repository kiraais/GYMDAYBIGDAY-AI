export const equipmentGroups = [
  ['Free weights', [
    ['dumbbell', 'Dumbbells'],
    ['barbell', 'Barbells'],
    ['weight-plates', 'Weight plates'],
    ['kettlebell', 'Kettlebells'],
    ['ez-curl-bar', 'EZ curl bar'],
    ['trap-bar', 'Trap bar'],
  ]],
  ['Racks and benches', [
    ['flat-bench', 'Flat bench'],
    ['adjustable-bench', 'Adjustable bench'],
    ['incline-bench', 'Incline bench'],
    ['decline-bench', 'Decline bench'],
    ['squat-rack', 'Squat rack'],
    ['power-rack', 'Power rack'],
    ['smith-machine', 'Smith machine'],
    ['preacher-curl-bench', 'Preacher curl bench'],
  ]],
  ['Cable equipment', [
    ['cable-crossover', 'Cable crossover machine'],
    ['functional-trainer', 'Functional trainer'],
    ['lat-pulldown', 'Lat pulldown machine'],
    ['seated-cable-row', 'Seated cable row machine'],
    ['cable-pulley', 'Cable pulley station'],
  ]],
  ['Resistance machines', [
    ['chest-press', 'Chest press machine'],
    ['incline-chest-press', 'Incline chest press machine'],
    ['pec-deck', 'Pec deck machine'],
    ['reverse-pec-deck', 'Reverse pec deck machine'],
    ['shoulder-press', 'Shoulder press machine'],
    ['lateral-raise', 'Lateral raise machine'],
    ['leg-press', 'Leg press machine'],
    ['leg-extension', 'Leg extension machine'],
    ['seated-leg-curl', 'Seated leg curl machine'],
    ['lying-leg-curl', 'Lying leg curl machine'],
    ['hack-squat', 'Hack squat machine'],
    ['standing-calf-raise', 'Standing calf raise machine'],
    ['seated-calf-raise', 'Seated calf raise machine'],
    ['hip-abductor', 'Hip abductor machine'],
    ['hip-adductor', 'Hip adductor machine'],
    ['assisted-pull-up-dip', 'Assisted pull-up and dip machine'],
    ['glute-drive', 'Glute drive or hip thrust machine'],
    ['abdominal-crunch', 'Abdominal crunch machine'],
    ['back-extension', 'Back extension machine'],
    ['t-bar-row', 'T-bar row machine'],
    ['bicep-curl', 'Bicep curl machine'],
    ['triceps-extension', 'Triceps extension machine'],
  ]],
  ['Cardiovascular equipment', [
    ['treadmill', 'Treadmill'],
    ['stationary-bike', 'Stationary bicycle'],
    ['elliptical', 'Elliptical machine'],
    ['rowing-machine', 'Rowing machine'],
    ['stair-climber', 'Stair climber'],
    ['air-bike', 'Air bike'],
  ]],
  ['Functional training', [
    ['resistance-band', 'Resistance bands'],
    ['pull-up-bar', 'Pull-up bar'],
    ['dip-station', 'Dip station'],
    ['medicine-ball', 'Medicine ball'],
    ['stability-ball', 'Stability ball'],
    ['suspension-trainer', 'Suspension trainer'],
    ['plyometric-box', 'Plyometric box'],
    ['battle-ropes', 'Battle ropes'],
    ['jump-rope', 'Jump rope'],
    ['exercise-mat', 'Exercise mat'],
    ['foam-roller', 'Foam roller'],
  ]],
];

export const equipmentNames = new Map([
  ['none', 'Bodyweight'],
  ...equipmentGroups.flatMap(([, options]) => options),
]);

export const equipmentPresets = new Map([
  ['full', ['Full Gym Access', [...equipmentNames.keys()].filter(id => id !== 'none')]],
  ['home', ['Home Gym', ['dumbbell', 'kettlebell', 'adjustable-bench', 'resistance-band', 'exercise-mat']]],
  ['limited', ['Limited Equipment', ['resistance-band', 'exercise-mat']]],
  ['bodyweight', ['Bodyweight Only', []]],
  ['custom', ['Custom Equipment', []]],
]);

export const cardioEquipment = new Set(equipmentGroups.find(([label]) => label === 'Cardiovascular equipment')[1].map(([id]) => id));

export function equipmentId(value) {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return id === 'dumbbells' ? 'dumbbell' : id;
}

export function requiredEquipment(value) {
  return typeof value === 'string' ? value.split('+').map(equipmentId).filter(Boolean) : [];
}

export function equipmentLabel(value) {
  return requiredEquipment(value).map(id => equipmentNames.get(id) ?? id).join(', ');
}

export function equipmentMatches(id, query) {
  const name = equipmentNames.get(id);
  if (!name) return false;
  const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const search = normalize(query);
  return [id, name, ...(id === 'none' ? ['no equipment'] : [])]
    .some(value => normalize(value).includes(search));
}

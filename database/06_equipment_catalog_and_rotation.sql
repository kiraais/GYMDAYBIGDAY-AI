-- Apply after 05_workout_operations.sql.
begin;

insert into public.muscle_groups (slug, name) values
  ('calves', 'Calves'), ('adductors', 'Adductors'), ('lower-back', 'Lower back')
on conflict (slug) do nothing;

-- A plus sign separates equipment IDs when all items are required.
create temporary table expanded_exercise_seed (
  slug text primary key, name text, instructions text, equipment text, difficulty text, muscles text
) on commit drop;

insert into expanded_exercise_seed values
  ('bodyweight-reverse-lunge', 'Reverse lunge', 'Step back, bend both knees as comfortable, then return to standing.', 'none', 'beginner', 'quadriceps,glutes'),
  ('bodyweight-bird-dog', 'Bird dog', 'On hands and knees, extend opposite limbs while keeping your torso steady.', 'none', 'beginner', 'core,glutes'),
  ('wall-push-up', 'Wall push-up', 'Place hands on a wall, bend your elbows, and press back.', 'none', 'beginner', 'chest,triceps'),
  ('standing-calf-raise-bodyweight', 'Bodyweight calf raise', 'Raise your heels and lower them slowly.', 'none', 'beginner', 'calves'),
  ('side-plank', 'Side plank', 'Support yourself on one forearm and hold with hips lifted.', 'none', 'intermediate', 'core,shoulders'),
  ('dumbbell-goblet-squat', 'Dumbbell goblet squat', 'Hold one dumbbell close to the chest and squat with control.', 'dumbbell', 'beginner', 'quadriceps,glutes'),
  ('barbell-curl', 'Barbell curl', 'Keep your upper arms still and curl the bar.', 'barbell', 'intermediate', 'biceps'),
  ('plate-front-raise', 'Plate front raise', 'Raise a light plate to shoulder height and lower it slowly.', 'weight-plates', 'intermediate', 'shoulders'),
  ('kettlebell-deadlift', 'Kettlebell deadlift', 'Hinge at the hips, grasp the bell, and stand tall.', 'kettlebell', 'beginner', 'glutes,hamstrings'),
  ('ez-bar-curl', 'EZ bar curl', 'Curl the bar while keeping your elbows close to your sides.', 'ez-curl-bar', 'beginner', 'biceps'),
  ('trap-bar-deadlift', 'Trap bar deadlift', 'Stand inside the bar and push through your feet to rise.', 'trap-bar', 'intermediate', 'glutes,quadriceps'),
  ('flat-bench-dumbbell-press', 'Flat bench dumbbell press', 'Lie on the bench and press the weights above your chest.', 'flat-bench+dumbbell', 'intermediate', 'chest,triceps'),
  ('adjustable-bench-supported-row', 'Adjustable bench supported row', 'Rest your chest against the angled bench and draw the weights toward your ribs.', 'adjustable-bench+dumbbell', 'intermediate', 'upper-back,biceps'),
  ('incline-bench-dumbbell-press', 'Incline bench dumbbell press', 'Support your back on the bench and press up with control.', 'incline-bench+dumbbell', 'intermediate', 'chest,shoulders'),
  ('decline-dumbbell-press', 'Decline dumbbell press', 'Secure your legs, then lower and press the weights in a controlled range.', 'decline-bench+dumbbell', 'advanced', 'chest,triceps'),
  ('rack-barbell-squat', 'Rack barbell squat', 'Set the safeties, brace your torso, and squat to a comfortable depth.', 'squat-rack+barbell+weight-plates', 'advanced', 'quadriceps,glutes'),
  ('rack-barbell-press', 'Power rack barbell press', 'Set the safeties and press the bar above your head.', 'power-rack+barbell', 'intermediate', 'shoulders,triceps'),
  ('smith-squat', 'Smith machine squat', 'Set the safety stops and squat through a comfortable range.', 'smith-machine', 'intermediate', 'quadriceps,glutes'),
  ('preacher-ez-curl', 'EZ preacher curl', 'Support the upper arms on the pad and curl without bouncing.', 'preacher-curl-bench+ez-curl-bar', 'intermediate', 'biceps'),
  ('cable-crossover-fly', 'Cable crossover fly', 'Bring the handles together in front of the chest with elbows slightly bent.', 'cable-crossover', 'intermediate', 'chest,shoulders'),
  ('functional-trainer-press', 'Functional trainer press', 'Use a stable stance and press both handles forward.', 'functional-trainer', 'intermediate', 'chest,triceps'),
  ('lat-pulldown', 'Lat pulldown', 'Draw the handle toward the upper chest and return slowly.', 'lat-pulldown', 'beginner', 'upper-back,biceps'),
  ('seated-cable-row', 'Seated cable row', 'Sit upright and pull the handle toward your lower ribs.', 'seated-cable-row', 'beginner', 'upper-back,biceps'),
  ('cable-triceps-pushdown', 'Cable triceps pushdown', 'Keep your elbows by your sides and extend your arms.', 'cable-pulley', 'beginner', 'triceps'),
  ('machine-chest-press', 'Machine chest press', 'Adjust the seat so the handles line up with your chest and press forward.', 'chest-press', 'beginner', 'chest,triceps'),
  ('machine-incline-press', 'Machine incline chest press', 'Press the handles upward and return with control.', 'incline-chest-press', 'beginner', 'chest,shoulders'),
  ('machine-pec-fly', 'Machine pec fly', 'Bring the pads together through a comfortable range.', 'pec-deck', 'beginner', 'chest'),
  ('machine-reverse-fly', 'Machine reverse fly', 'Face the pad and open the handles to the sides.', 'reverse-pec-deck', 'beginner', 'shoulders,upper-back'),
  ('machine-shoulder-press', 'Machine shoulder press', 'With your back supported, press the handles overhead.', 'shoulder-press', 'beginner', 'shoulders,triceps'),
  ('machine-lateral-raise', 'Machine lateral raise', 'Raise your upper arms outward to a comfortable height.', 'lateral-raise', 'beginner', 'shoulders'),
  ('machine-leg-press', 'Leg press', 'Keep your hips supported and press the platform without locking your knees.', 'leg-press', 'beginner', 'quadriceps,glutes'),
  ('machine-leg-extension', 'Leg extension', 'Align your knees with the pivot and extend your lower legs.', 'leg-extension', 'beginner', 'quadriceps'),
  ('machine-seated-leg-curl', 'Seated leg curl', 'Adjust the pad, then curl your heels down and back.', 'seated-leg-curl', 'beginner', 'hamstrings'),
  ('machine-lying-leg-curl', 'Lying leg curl', 'Keep your hips on the pad and bend your knees.', 'lying-leg-curl', 'beginner', 'hamstrings'),
  ('machine-hack-squat', 'Hack squat', 'Support your back and bend your knees through a comfortable range.', 'hack-squat', 'intermediate', 'quadriceps,glutes'),
  ('machine-standing-calf', 'Standing machine calf raise', 'Raise and lower your heels without bouncing.', 'standing-calf-raise', 'beginner', 'calves'),
  ('machine-seated-calf', 'Seated machine calf raise', 'Secure the thigh pad and lift your heels.', 'seated-calf-raise', 'beginner', 'calves'),
  ('machine-hip-abduction', 'Machine hip abduction', 'Press your knees outward while your hips remain supported.', 'hip-abductor', 'beginner', 'glutes'),
  ('machine-hip-adduction', 'Machine hip adduction', 'Bring the pads together slowly without shifting your hips.', 'hip-adductor', 'beginner', 'adductors'),
  ('assisted-pull-up', 'Assisted pull-up', 'Choose adequate assistance and pull without swinging.', 'assisted-pull-up-dip', 'beginner', 'upper-back,biceps'),
  ('machine-hip-thrust', 'Machine hip thrust', 'Secure the pad and lift your hips while keeping your ribs relaxed.', 'glute-drive', 'beginner', 'glutes,hamstrings'),
  ('machine-crunch', 'Machine abdominal crunch', 'Use a small controlled curl without pulling with your arms.', 'abdominal-crunch', 'beginner', 'core'),
  ('machine-back-extension', 'Machine back extension', 'Move through a comfortable range and stop near a neutral position.', 'back-extension', 'intermediate', 'lower-back,glutes'),
  ('machine-t-bar-row', 'Machine T-bar row', 'Keep your torso supported and pull the handles toward your ribs.', 't-bar-row', 'intermediate', 'upper-back,biceps'),
  ('machine-biceps-curl', 'Machine biceps curl', 'Align your elbows with the pivot and curl the handles.', 'bicep-curl', 'beginner', 'biceps'),
  ('machine-triceps-extension', 'Machine triceps extension', 'Support your upper arms and extend slowly.', 'triceps-extension', 'beginner', 'triceps'),
  ('treadmill-walk', 'Treadmill walk', 'Walk at a pace that lets you speak comfortably.', 'treadmill', 'beginner', 'quadriceps,calves'),
  ('stationary-bike-easy', 'Stationary bicycle ride', 'Adjust the saddle and pedal steadily at light resistance.', 'stationary-bike', 'beginner', 'quadriceps,glutes'),
  ('elliptical-easy', 'Elliptical stride', 'Stand upright and use a steady, comfortable stride.', 'elliptical', 'beginner', 'quadriceps,glutes'),
  ('rowing-machine-easy', 'Rowing machine interval', 'Push with the legs before pulling the handle toward your ribs.', 'rowing-machine', 'intermediate', 'upper-back,quadriceps'),
  ('stair-climber-easy', 'Stair climber interval', 'Use a comfortable speed and place each foot securely.', 'stair-climber', 'intermediate', 'quadriceps,glutes'),
  ('air-bike-easy', 'Air bike interval', 'Pedal and move the handles at a controlled pace.', 'air-bike', 'beginner', 'quadriceps,shoulders'),
  ('band-row', 'Resistance band row', 'Secure the band to a suitable anchor and pull toward the ribs.', 'resistance-band', 'beginner', 'upper-back,biceps'),
  ('bar-pull-up', 'Pull-up', 'Grip the bar and pull smoothly without using momentum.', 'pull-up-bar', 'advanced', 'upper-back,biceps'),
  ('parallel-bar-dip', 'Parallel bar dip', 'Support yourself on the bars and use a comfortable depth.', 'dip-station', 'advanced', 'triceps,chest'),
  ('medicine-ball-squat', 'Medicine ball squat', 'Hold the ball close and bend your knees and hips together.', 'medicine-ball', 'beginner', 'quadriceps,glutes'),
  ('stability-ball-hamstring-curl', 'Stability ball hamstring curl', 'With heels on the ball, lift the hips and roll the ball toward you.', 'stability-ball', 'intermediate', 'hamstrings,glutes'),
  ('suspension-row', 'Suspension trainer row', 'Brace your body and pull toward the handles.', 'suspension-trainer', 'beginner', 'upper-back,biceps'),
  ('box-step-up', 'Box step-up', 'Use a low stable box and step down under control.', 'plyometric-box', 'beginner', 'quadriceps,glutes'),
  ('battle-rope-waves', 'Battle rope waves', 'Use a steady stance and make small alternating waves.', 'battle-ropes', 'intermediate', 'shoulders,core'),
  ('jump-rope-interval', 'Jump rope interval', 'Use small hops and a steady rhythm on a clear surface.', 'jump-rope', 'intermediate', 'calves,quadriceps'),
  ('mat-dead-bug', 'Mat dead bug', 'Lie on your back and extend opposite limbs while keeping your torso steady.', 'exercise-mat', 'beginner', 'core'),
  ('foam-roll-calves', 'Calf foam rolling', 'Roll the calf gently and avoid pressure on joints.', 'foam-roller', 'beginner', 'calves');

insert into public.exercises (slug, name, instructions, equipment, difficulty)
select slug, name, instructions, equipment, difficulty from expanded_exercise_seed
on conflict do nothing;

insert into public.exercise_muscle_groups (exercise_id, muscle_group_id, is_primary)
select exercise.id, muscle.id, mapping.position = 1
from expanded_exercise_seed seed
join public.exercises exercise on exercise.slug = seed.slug
cross join lateral unnest(string_to_array(seed.muscles, ',')) with ordinality as mapping(slug, position)
join public.muscle_groups muscle on muscle.slug = mapping.slug
on conflict (exercise_id, muscle_group_id) do nothing;

-- A user can advance each saved recommendation batch only once.
create unique index if not exists ai_recommendations_batch_transition_idx
  on public.ai_recommendations (user_id, (content->>'previous_batch_id'))
  where content ? 'previous_batch_id';

commit;

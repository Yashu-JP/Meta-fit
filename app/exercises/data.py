"""Exercise library used by Anatomy and Workout Planner.

Each entry carries an explicit demonstration-media placeholder state so a real
image or video URL can be attached later without changing the UI contract.
"""

from __future__ import annotations

import re

EXERCISE_CATEGORIES = [
    {"id": "chest", "label": "Chest", "icon": "chest"},
    {"id": "back", "label": "Back", "icon": "back"},
    {"id": "shoulders", "label": "Shoulders", "icon": "shoulders"},
    {"id": "biceps", "label": "Biceps", "icon": "biceps"},
    {"id": "triceps", "label": "Triceps", "icon": "triceps"},
    {"id": "forearms", "label": "Forearms", "icon": "forearms"},
    {"id": "core", "label": "Core", "icon": "core"},
    {"id": "quads", "label": "Quadriceps", "icon": "quads"},
    {"id": "hamstrings", "label": "Hamstrings", "icon": "hamstrings"},
    {"id": "glutes", "label": "Glutes", "icon": "glutes"},
    {"id": "calves", "label": "Calves", "icon": "calves"},
    {"id": "full_body", "label": "Full-body", "icon": "fullbody"},
    {"id": "cardio", "label": "Cardio", "icon": "cardio"},
    {"id": "mobility", "label": "Mobility", "icon": "mobility"},
]


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _ex(name, category, target_muscle, target_ids, equipment, difficulty, sets, reps, description, cue):
    return {
        "id": _slug(name),
        "name": name,
        "category": category,
        "target_muscle": target_muscle,
        "target_ids": target_ids,
        "equipment": equipment,
        "difficulty": difficulty,
        "sets": sets,
        "reps": reps,
        "description": description,
        "cue": cue,
        "demo": {"type": "placeholder", "media_url": None, "label": "Demonstration media slot — connect a video or image URL in the exercise library"},
    }


EXERCISES: list[dict] = [
    # Chest
    _ex("Barbell bench press", "chest", "Pectoralis major", ["pec_major"], "Barbell, bench, rack", "Intermediate", 4, "6–10", "Classic horizontal press for chest and triceps strength.", "Set shoulder blades down and back; lower with control to mid-chest."),
    _ex("Incline dumbbell press", "chest", "Pectoralis major (clavicular)", ["pec_major", "ant_deltoid"], "Dumbbells, incline bench", "Intermediate", 3, "8–12", "Incline press that biases the upper chest and front delts.", "Keep elbows about 45° from torso and press without clanking weights."),
    _ex("Push-up", "chest", "Pectoralis major", ["pec_major", "triceps", "rectus_abdominis"], "Bodyweight", "Beginner", 3, "10–20", "Scalable bodyweight pressing movement with core demand.", "Create a straight line from head to heel and push the floor away."),
    _ex("Cable chest fly", "chest", "Pectoralis major", ["pec_major", "pec_minor"], "Cable station", "Beginner", 3, "12–15", "Isolation fly with constant tension through the squeeze.", "Keep a soft elbow bend and hug an imaginary tree."),
    # Back
    _ex("Pull-up", "back", "Latissimus dorsi", ["lats", "biceps", "rhomboids"], "Pull-up bar", "Intermediate", 4, "6–10", "Vertical pulling benchmark for back width and grip.", "Start from active shoulders and drive elbows toward the ribs."),
    _ex("Lat pulldown", "back", "Latissimus dorsi", ["lats", "biceps"], "Cable station", "Beginner", 3, "10–12", "Knee-height cable pull for lat strength and control.", "Lean back slightly and pull the bar toward the collarbone."),
    _ex("Bent-over barbell row", "back", "Rhomboids & lats", ["lats", "rhomboids", "trapezius"], "Barbell", "Intermediate", 4, "8–10", "Hip-hinged horizontal row for back thickness.", "Brace the trunk and pull the bar to the lower ribs."),
    _ex("Seated cable row", "back", "Middle back", ["rhomboids", "lats", "trapezius"], "Cable station", "Beginner", 3, "10–12", "Stable seated row that trains scapular retraction.", "Keep the chest tall and avoid rocking the torso."),
    # Shoulders
    _ex("Overhead dumbbell press", "shoulders", "Deltoids", ["ant_deltoid", "lat_deltoid", "triceps"], "Dumbbells, bench", "Intermediate", 4, "8–10", "Vertical press for shoulder strength and overhead stability.", "Brace abs, keep ribs down and press slightly forward of the ears."),
    _ex("Dumbbell lateral raise", "shoulders", "Lateral deltoid", ["lat_deltoid"], "Dumbbells", "Beginner", 3, "12–15", "Isolation raise for shoulder width and deltoid endurance.", "Lead with elbows and stop around shoulder height."),
    _ex("Face pull", "shoulders", "Rear deltoid & rotators", ["post_deltoid", "rhomboids", "trapezius"], "Cable, rope", "Beginner", 3, "12–15", "Upper-back and shoulder-health staple for posture.", "Pull rope toward the forehead with thumbs pointing back."),
    _ex("Arnold press", "shoulders", "Anterior & lateral deltoid", ["ant_deltoid", "lat_deltoid"], "Dumbbells, bench", "Intermediate", 3, "8–12", "Rotating press that moves through multiple deltoid angles.", "Rotate smoothly from palms-in to palms-forward without shrugging."),
    # Biceps
    _ex("Dumbbell curl", "biceps", "Biceps brachii", ["biceps", "forearms"], "Dumbbells", "Beginner", 3, "10–12", "Foundational elbow flexion for biceps size and strength.", "Keep elbows pinned near the ribs and squeeze at the top."),
    _ex("Hammer curl", "biceps", "Biceps brachii & brachialis", ["biceps", "forearms"], "Dumbbells", "Beginner", 3, "10–12", "Neutral-grip curl that emphasises brachialis and forearm.", "Avoid swinging; lower for a slow three-count."),
    _ex("Incline dumbbell curl", "biceps", "Biceps brachii (long head)", ["biceps"], "Dumbbells, incline bench", "Intermediate", 3, "8–12", "Stretched-position curl for the long head of the biceps.", "Let arms hang fully and curl without lifting elbows."),
    # Triceps
    _ex("Cable triceps pushdown", "triceps", "Triceps brachii", ["triceps"], "Cable, rope or bar", "Beginner", 3, "10–15", "Controlled elbow extension with constant cable tension.", "Pin elbows to your sides and fully straighten without leaning."),
    _ex("Overhead rope extension", "triceps", "Triceps brachii (long head)", ["triceps"], "Cable, rope", "Intermediate", 3, "10–12", "Overhead stretch-position triceps extension.", "Keep upper arms beside the ears and move only at the elbows."),
    _ex("Close-grip bench press", "triceps", "Triceps brachii", ["triceps", "pec_major"], "Barbell, bench", "Intermediate", 3, "8–10", "Compound press with a narrower grip to bias the triceps.", "Use a shoulder-width grip and keep elbows tucked."),
    # Forearms
    _ex("Farmer's carry", "forearms", "Forearm flexors & grip", ["forearms", "trapezius", "rectus_abdominis"], "Dumbbells or kettlebells", "Beginner", 3, "30–40 m", "Loaded carry for grip, forearms and trunk stability.", "Stand tall, pack shoulders and take controlled steps."),
    _ex("Wrist curl", "forearms", "Wrist flexors", ["forearms"], "Dumbbells, bench", "Beginner", 3, "12–20", "Isolated wrist flexion for forearm hypertrophy.", "Rest forearms on thighs and move only at the wrists."),
    _ex("Reverse wrist curl", "forearms", "Wrist extensors", ["forearms"], "Dumbbells, bench", "Beginner", 3, "12–20", "Trains the top of the forearm and balances wrist strength.", "Use light load and pause at the top of each rep."),
    # Core
    _ex("Dead bug", "core", "Deep core stabilisers", ["transverse_abdominis", "rectus_abdominis", "obliques"], "Bodyweight, mat", "Beginner", 3, "8 per side", "Anti-extension drill that teaches rib-pelvis control.", "Press the lower back gently into the floor as limbs extend."),
    _ex("Side plank", "core", "Obliques & gluteus medius", ["obliques", "transverse_abdominis", "glute_med"], "Bodyweight, mat", "Beginner", 3, "30–45 sec per side", "Lateral core hold for trunk and hip stability.", "Stack shoulders and hips; push the floor away with the forearm."),
    _ex("Pallof press", "core", "Obliques (anti-rotation)", ["obliques", "transverse_abdominis"], "Cable, resistance band", "Intermediate", 3, "10 per side", "Anti-rotation press that builds robust trunk stiffness.", "Resist the cable's pull and avoid twisting the torso."),
    _ex("Hanging knee raise", "core", "Rectus abdominis & hip flexors", ["rectus_abdominis", "transverse_abdominis"], "Pull-up bar", "Intermediate", 3, "10–15", "Bodyweight flexion challenge for the lower abdominals.", "Curl the pelvis up instead of only swinging the legs."),
    # Quads
    _ex("Back squat", "quads", "Quadriceps & glutes", ["quads", "glute_max", "adductors", "hamstrings"], "Barbell, rack", "Intermediate", 4, "5–8", "Foundational lower-body strength lift for quads and glutes.", "Brace hard, sit between the hips and keep mid-foot pressure."),
    _ex("Goblet squat", "quads", "Quadriceps & glutes", ["quads", "glute_max", "adductors"], "Dumbbell or kettlebell", "Beginner", 3, "10–12", "Front-loaded squat that teaches upright torso and depth.", "Keep the weight close to the chest and knees tracking over toes."),
    _ex("Bulgarian split squat", "quads", "Quadriceps & gluteus medius", ["quads", "glute_max", "glute_med"], "Dumbbells, bench", "Intermediate", 3, "8–10 per leg", "Unilateral leg builder for strength and hip stability.", "Lower straight down with a slight forward lean and drive through mid-foot."),
    _ex("Leg extension", "quads", "Quadriceps", ["quads"], "Leg extension machine", "Beginner", 3, "10–15", "Isolation knee extension for quadriceps hypertrophy.", "Pause at full extension without slamming the stack."),
    # Hamstrings
    _ex("Romanian deadlift", "hamstrings", "Hamstrings & glutes", ["hamstrings", "glute_max"], "Barbell or dumbbells", "Intermediate", 4, "8–10", "Hip-hinge that loads hamstrings in a stretched position.", "Push hips back with a flat back; feel the hamstrings stretch."),
    _ex("Lying leg curl", "hamstrings", "Hamstrings", ["hamstrings", "gastrocnemius"], "Leg curl machine", "Beginner", 3, "10–15", "Knee-flexion isolation for hamstring hypertrophy.", "Keep hips down and curl without bouncing."),
    _ex("Nordic hamstring curl", "hamstrings", "Hamstrings (eccentric)", ["hamstrings"], "Partner or anchor, mat", "Advanced", 3, "4–6", "High-level eccentric hamstring exercise for resilience.", "Lower as slowly as possible and catch yourself with the hands."),
    # Glutes
    _ex("Barbell hip thrust", "glutes", "Gluteus maximus", ["glute_max", "hamstrings"], "Barbell, bench, pad", "Intermediate", 4, "8–12", "Loaded hip extension with peak tension at lockout.", "Tuck the chin, drive through heels and squeeze glutes without arching."),
    _ex("Glute bridge", "glutes", "Gluteus maximus", ["glute_max", "hamstrings"], "Bodyweight, mat", "Beginner", 3, "12–20", "Beginner-friendly hip extension activation drill.", "Press through the whole foot and stop before the back arches."),
    _ex("Cable kickback", "glutes", "Gluteus maximus", ["glute_max"], "Cable, ankle strap", "Beginner", 3, "12–15 per side", "Isolation hip extension with a strong glute squeeze.", "Keep the torso still and kick back with control."),
    _ex("Banded lateral walk", "glutes", "Gluteus medius", ["glute_med", "glute_min"], "Resistance band", "Beginner", 3, "12–16 steps per side", "Hip abduction endurance for pelvic stability.", "Stay quarter-squatted and keep toes pointing forward."),
    # Calves
    _ex("Standing calf raise", "calves", "Gastrocnemius", ["gastrocnemius", "soleus"], "Calf machine or step", "Beginner", 4, "12–15", "Straight-leg plantar flexion for calf strength.", "Pause at the top and lower into a deep heel stretch."),
    _ex("Seated calf raise", "calves", "Soleus", ["soleus", "gastrocnemius"], "Seated calf machine", "Beginner", 3, "12–20", "Bent-knee calf raise that biases the soleus.", "Pause at the bottom stretch and keep reps slow."),
    _ex("Single-leg calf raise", "calves", "Gastrocnemius & soleus", ["gastrocnemius", "soleus", "tibialis"], "Bodyweight, step", "Intermediate", 3, "10–15 per side", "Unilateral calf strength and ankle control drill.", "Use a fingertip for balance and keep the heel lowering controlled."),
    # Full body
    _ex("Conventional deadlift", "full_body", "Posterior chain", ["glute_max", "hamstrings", "lats", "trapezius", "rectus_abdominis"], "Barbell", "Intermediate", 4, "4–6", "Full-body hinge that builds posterior-chain strength.", "Brace, push the floor away and keep the bar close to the legs."),
    _ex("Kettlebell swing", "full_body", "Posterior chain & cardio", ["glute_max", "hamstrings", "rectus_abdominis", "trapezius"], "Kettlebell", "Intermediate", 3, "15–20", "Explosive hip hinge for power and conditioning.", "Snap the hips and let the arms float; keep the back flat."),
    _ex("Burpee", "full_body", "Full body & conditioning", ["quads", "pec_major", "glute_max", "transverse_abdominis"], "Bodyweight", "Intermediate", 3, "8–12", "Full-body conditioning move that elevates heart rate fast.", "Land softly and keep the core braced through the push-up."),
    _ex("Dumbbell thruster", "full_body", "Full body", ["quads", "glute_max", "ant_deltoid", "triceps"], "Dumbbells", "Intermediate", 3, "10–12", "Front squat into overhead press for metabolic conditioning.", "Use leg drive from the squat to start the press."),
    # Cardio
    _ex("Brisk outdoor walk", "cardio", "Aerobic system", ["quads", "gastrocnemius", "glute_max"], "None (outdoors)", "Beginner", 1, "30–45 min", "Low-impact aerobic base builder that supports recovery.", "Keep an effort where you can talk but not sing."),
    _ex("Easy tempo run", "cardio", "Aerobic system", ["quads", "hamstrings", "gastrocnemius", "glute_max"], "Running shoes", "Intermediate", 1, "20–35 min", "Steady running session to develop aerobic endurance.", "Start slower than feels natural and keep cadence light."),
    _ex("Rowing intervals", "cardio", "Aerobic & pulling power", ["lats", "quads", "glute_max", "rhomboids"], "Rowing machine", "Intermediate", 6, "1 min hard / 1 min easy", "Low-impact intervals for aerobic and anaerobic fitness.", "Drive with legs, then lean back, then pull with arms."),
    _ex("Jump rope", "cardio", "Aerobic system & calves", ["gastrocnemius", "soleus", "forearms"], "Jump rope", "Beginner", 5, "60 sec on / 30 sec off", "Portable conditioning tool for coordination and calf endurance.", "Stay on the balls of the feet and keep elbows close to the ribs."),
    # Mobility
    _ex("World's greatest stretch", "mobility", "Hips, hamstrings & thoracic spine", ["hamstrings", "adductors", "obliques", "glute_max"], "Bodyweight, mat", "Beginner", 2, "5 per side", "Multi-planar warm-up flow for hips and upper back.", "Move slowly and rotate from the rib cage, not the lower back."),
    _ex("Cat-cow flow", "mobility", "Spinal mobility", ["rectus_abdominis", "obliques", "trapezius"], "Bodyweight, mat", "Beginner", 2, "8–10 slow reps", "Gentle flexion-extension flow to mobilise the spine.", "Coordinate breath with movement and stay within a comfortable range."),
    _ex("90/90 hip switch", "mobility", "Hip internal & external rotation", ["glute_med", "adductors", "glute_max"], "Bodyweight, mat", "Intermediate", 2, "8 per side", "Seated hip rotation drill for controlled hip mobility.", "Sit tall, move slowly and avoid collapsing through the lower back."),
    _ex("Ankle rock", "mobility", "Ankle dorsiflexion", ["tibialis", "soleus", "gastrocnemius"], "Bodyweight, wall", "Beginner", 2, "10–12 per side", "Closed-chain ankle mobility drill for squat depth and gait.", "Keep the heel down and drive the knee over the second toe."),
]

EXERCISES_BY_ID = {item["id"]: item for item in EXERCISES}


def exercise_categories_with_counts() -> list[dict]:
    return [{**category, "count": sum(1 for e in EXERCISES if e["category"] == category["id"])} for category in EXERCISE_CATEGORIES]

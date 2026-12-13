"""Build versioned datasets, evaluate grouped holdouts, and export Node inference data."""
import argparse
import hashlib
import json
from difflib import SequenceMatcher
from itertools import product
from pathlib import Path
import re

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, ndcg_score

ROOT = Path(__file__).resolve().parents[2]
AI = ROOT / "ai"
VERSION = "arangco-v1"
SEED = 41
FEATURES = ["durationRatio", "levelGap", "missingEquipment", "gearRatio", "muscleCount",
            "recentOverlap", "weeklyLoad", "exerciseCount", "setsPerExercise", "cardioRatio",
            "strengthGoal", "enduranceGoal"]
WORDS = r"[a-z0-9]{2,}"
OBJECTIVES = ["General Fitness", "Strength Improvement", "Muscle Building",
              "Weight Management", "Endurance Improvement"]
MUSCLES = ["chest", "upper-back", "quadriceps", "glutes", "core", "biceps", "shoulders", "hamstrings"]
GEAR = ["dumbbell", "barbell", "kettlebell", "exercise-mat", "resistance-band", "treadmill"]


def read(name, revision=1):
    return json.loads((AI / "datasets" / f"{name}.v{revision}.json").read_text(encoding="utf-8"))


def write(path, value, compact=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False,
                               separators=(",", ":") if compact else None,
                               indent=None if compact else 2) + "\n", encoding="utf-8", newline="\n")


def extract_exercises():
    def sql(filename):
        return (ROOT / "database" / filename).read_text(encoding="utf-8-sig")

    def rows(body):
        return [[s.replace("''", "'") for s in re.findall(r"'((?:[^']|'')*)'", line)]
                for line in body.splitlines() if line.lstrip().startswith("('")]

    initial = sql("03_seed_data.sql")
    expanded = sql("06_equipment_catalog_and_rotation.sql")
    later = sql("08_training_preferences_and_week_fill.sql")
    mappings = {}
    for exercise, muscle, primary in re.findall(r"\('([^']+)', '([^']+)', (true|false)\)", initial):
        mappings.setdefault(exercise, []).append((muscle, primary == "true"))
    timed = set(re.findall(r"'([^']+)'", later.split("where slug in ")[1].split(";")[0]))
    output = []

    def add(slug, name, instructions, equipment, difficulty, primary, secondary, filename, movement=None):
        ids = [item.replace("dumbbells", "dumbbell") for item in equipment.split("+")]
        kind = movement or ("timed" if slug in timed or equipment in timed else "repetitions")
        output.append(dict(id=slug, name=name, primary=primary, secondary=secondary, equipment=ids,
                           difficulty=difficulty, exercise_type=kind, applicable_goals=(
                               ["General Fitness", "Weight Management", "Endurance Improvement"] if kind == "timed"
                               else ["General Fitness", "Strength Improvement", "Muscle Building"]),
                           instructions=instructions, source=f"database/{filename}", review="project_catalog"))

    for slug, name, instructions, equipment, difficulty in rows(initial.split("difficulty) values")[1].split("on conflict")[0]):
        add(slug, name, instructions, equipment, difficulty, [name for name, p in mappings[slug] if p],
            [name for name, p in mappings[slug] if not p], "03_seed_data.sql")
    for slug, name, instructions, equipment, difficulty, groups in rows(expanded.split("insert into expanded_exercise_seed values")[1].split(";")[0]):
        primary, *secondary = groups.split(",")
        add(slug, name, instructions, equipment, difficulty, [primary], secondary, "06_equipment_catalog_and_rotation.sql")
    for slug, name, instructions, movement, primary, secondary in rows(later.split("secondary_muscle) as (values")[1].split("), inserted")[0]):
        add(slug, name, instructions, "none", "beginner", [primary], [secondary],
            "08_training_preferences_and_week_fill.sql", movement)
    assert len({row["id"] for row in output}) == len(output)
    assert all(row["primary"] and row["instructions"] for row in output)
    return output


def vectorizer(corpus):
    return TfidfVectorizer(token_pattern=WORDS, ngram_range=(1, 2)).fit(corpus)


def vector_data(model):
    return {"vocab": model.vocabulary_, "idf": model.idf_.round(9).tolist()}


def chat_model(knowledge, revision=1):
    frame = pd.DataFrame(read("intents", revision))
    normalized = frame.text.str.lower().map(lambda value: " ".join(re.findall(WORDS, value)))
    assert normalized.is_unique
    for index, (value, split) in enumerate(zip(normalized, frame.split)):
        for other, other_split in zip(normalized.iloc[:index], frame.split.iloc[:index]):
            if split != other_split and SequenceMatcher(None, value, other).ratio() >= .89:
                raise ValueError(f"Near-duplicate across intent splits: {value!r} / {other!r}")
    train = frame[frame.split == "train"]
    validation = frame[frame.split == "validation"]
    test = frame[frame.split == "test"]
    vector = vectorizer(train.text)
    model = LogisticRegression(C=14, max_iter=500, random_state=SEED).fit(vector.transform(train.text), train.intent)
    valid_x = vector.transform(validation.text)
    test_x = vector.transform(test.text)
    validation_prob = model.predict_proba(valid_x)
    # Choose an abstention threshold using validation only, charging a wrong confident answer
    # more heavily for the v1 local-only system. V2 still routes unknown text to fallback.
    correct = model.predict(valid_x) == validation.intent.to_numpy()
    error_cost = 1 if revision == 2 else 2
    confidence = validation_prob.max(axis=1)
    threshold = max(np.arange(.12, .61, .01), key=lambda t:
                    (np.sum((confidence >= t) & correct) - error_cost * np.sum((confidence >= t) & ~correct), t))
    test_confidence = model.predict_proba(test_x).max(axis=1)
    predicted = model.predict(test_x)
    served = np.where(test_confidence >= threshold, predicted, "unknown")
    classes = model.classes_.tolist()
    lookup = vectorizer([item["keywords"] for item in knowledge])
    documents = lookup.transform([item["keywords"] for item in knowledge])
    checks = [
        ("upload an avatar photo", "profile_picture", "application", "validation"),
        ("does the talk test measure aerobic intensity", "intensity", "cardio", "validation"),
        ("quantum computing in space", None, "strength", "validation"),
        ("new image for my avatar", "profile_picture", "application", "test"),
        ("weekly cardio minutes recommended", "cardio", "cardio", "test"),
        ("weight management habits", "weight", "nutrition", "test"),
        ("rest intervals after sets", "recovery", "recovery", "test"),
        ("where are the overview stats", "overview", "application", "test"),
        ("unexplored deep sea robotics", None, "application", "test"),
    ]
    if revision == 2:
        checks.extend([
            ("how can i resume an unfinished workout draft", "workout_draft", "application", "test"),
            ("history of a cancelled plan", "schedule_history", "application", "test"),
            ("examples such as brisk walking and gentle cycling", "activity_examples", "cardio", "test"),
        ])
    similarities = []
    for question, expected, topic, split in checks:
        scores = (documents @ lookup.transform([question]).T).toarray().ravel()
        selected = max((i for i, item in enumerate(knowledge) if item["topic"] == topic), key=lambda i: scores[i])
        similarities.append((knowledge[selected]["id"], scores[selected], expected, split))
    retrieval_threshold = max(np.arange(.05, .41, .01), key=lambda t:
                              sum((item if score >= t else None) == expected
                                  for item, score, expected, split in similarities if split == "validation"))
    correct_lookup = [(item if score >= retrieval_threshold else None) == expected
                      for item, score, expected, split in similarities if split == "test"]
    metrics = dict(accuracy=accuracy_score(test.intent, predicted), macro_f1=f1_score(test.intent, predicted, average="macro"),
                   macro_precision=classification_report(test.intent, predicted, output_dict=True, zero_division=0)["macro avg"]["precision"],
                   macro_recall=classification_report(test.intent, predicted, output_dict=True, zero_division=0)["macro avg"]["recall"],
                   intent_report=classification_report(test.intent, predicted, output_dict=True, zero_division=0),
                   confusion_matrix=confusion_matrix(test.intent, predicted, labels=classes).tolist(),
                   class_order=classes, coverage=float(np.mean(served != "unknown")),
                   selective_accuracy=float(np.mean(served[served != "unknown"] == test.intent.to_numpy()[served != "unknown"])) if np.any(served != "unknown") else None,
                   out_of_scope_recall=float(np.mean(served[test.intent == "out_of_scope"] == "out_of_scope")),
                   retrieval_accuracy=float(np.mean(correct_lookup)), retrieval_test_size=len(correct_lookup),
                   split_sizes=frame.split.value_counts().to_dict())
    artifact = dict(vector=vector_data(vector), classes=classes, weights=model.coef_.round(9).tolist(),
                    intercept=model.intercept_.round(9).tolist(), threshold=round(float(threshold), 2),
                    retrieval=dict(vector=vector_data(lookup), threshold=round(float(retrieval_threshold), 2),
                                   documents=[list(zip(doc.indices.tolist(), doc.data.round(9).tolist()))
                                              for doc in documents], ids=[item["id"] for item in knowledge]))
    return artifact, metrics


def workout_data():
    rng = np.random.default_rng(SEED)
    profiles = list(product(OBJECTIVES, range(3), range(3), [20, 35, 50, 75, 120], [2, 3, 4, 5]))
    rng.shuffle(profiles)
    profiles = profiles[:300]
    rows = []
    for idx, (objective, experience, gear_level, minutes, frequency) in enumerate(profiles):
        available = GEAR[:[0, 3, 6][gear_level]]
        recent_sessions = int(rng.integers(0, frequency + 2))
        recent = list(rng.choice(MUSCLES, size=min(4, recent_sessions), replace=False))
        strength = objective in OBJECTIVES[1:3]
        endurance = objective in OBJECTIVES[3:]
        split = "train" if idx < 210 else "validation" if idx < 255 else "test"
        for candidate in range(8):
            duration = int(minutes * rng.uniform(.42, 1.18))
            difficulty = int(rng.choice([experience, max(0, experience - 1), min(2, experience + (candidate % 3 == 0))]))
            equipment = list(rng.choice(available or ["none"], size=1))
            if candidate == 0 and gear_level < 2:
                equipment = ["treadmill"]
            targets = list(rng.choice(MUSCLES, size=int(rng.integers(2, 8)), replace=False))
            exercise_count = int(rng.integers(len(targets), len(targets) + 5))
            sets = int(rng.integers(1, 5))
            gear_ratio = 0. if equipment == ["none"] else (1. if "treadmill" in equipment else float(rng.uniform(.25, 1)))
            cardio_ratio = float(rng.choice([0., .2, .4, .6]))
            overlap = len(set(recent) & set(targets)) / len(targets)
            missing = len(set(equipment) - set(available) - {"none"})
            values = [duration / minutes, experience - difficulty, missing, gear_ratio, len(targets), overlap,
                      recent_sessions / frequency, exercise_count, sets, cardio_ratio, int(strength), int(endurance)]
            eligible = not missing and difficulty <= experience and duration <= minutes
            # Synthetic rubric. Preferences differ by objective and recent workload.
            suitability = eligible and duration >= minutes * .65 and (overlap <= .6 or recent_sessions < frequency)
            suitability = suitability and (not strength or sets >= 2 and cardio_ratio <= .2)
            suitability = suitability and (not endurance or sets <= 3)
            suitability = suitability and (experience > 0 or sets <= 3 or recent_sessions == 0)
            rows.append(dict(group=idx, candidate=candidate, split=split, origin="synthetic rubric",
                             objective=objective, experience=experience, available_equipment=available,
                             preferred_minutes=minutes, frequency=frequency, difficulty=difficulty,
                             required_equipment=equipment, muscles=targets, duration=duration,
                             recent_sessions=recent_sessions, recent_muscles=recent, eligible=eligible,
                             suitable=int(suitability), **dict(zip(FEATURES, values))))
    return rows


def ranking(frame):
    precision, ndcg, compatibility, duration, diversity = [], [], [], [], []
    for _, group in frame[frame.eligible].groupby("group"):
        chosen = group.sort_values("score", ascending=False, kind="stable").head(3)
        precision.append(chosen.suitable.mean())
        if len(group) > 1:
            ndcg.append(ndcg_score([group.suitable], [group.score], k=3))
        compatibility.extend(chosen.missingEquipment == 0)
        duration.extend(chosen.durationRatio <= 1)
        sets = list(chosen.muscles.map(set))
        diversity.extend(1 - len(a & b) / len(a | b) for i, a in enumerate(sets) for b in sets[i + 1:])
    return dict(precision_at_3=np.mean(precision), ndcg_at_3=np.mean(ndcg),
                equipment_compliance=np.mean(compatibility), duration_compliance=np.mean(duration),
                muscle_jaccard_distance=np.mean(diversity))


def workout_model(rows):
    frame = pd.DataFrame(rows)
    train = frame[frame.split == "train"]
    validation = frame[frame.split == "validation"].copy()
    test = frame[frame.split == "test"].copy()
    model = RandomForestClassifier(n_estimators=32, max_depth=7, min_samples_leaf=4, random_state=SEED)
    model.fit(train[FEATURES], train.suitable)
    validation["score"] = model.predict_proba(validation[FEATURES])[:, 1]
    thresholds = np.arange(.25, .76, .025)
    threshold = max(thresholds, key=lambda t: f1_score(validation.suitable, validation.score >= t))
    test["score"] = model.predict_proba(test[FEATURES])[:, 1]
    forest_metrics = ranking(test)
    # The engine orders candidates by its existing movement/recovery rules. These synthetic
    # records do not have exercise order, so compare against a declared rule-score proxy.
    baseline = test.assign(score=test.durationRatio + .05 * test.muscleCount - .2 * test.recentOverlap)
    scores = classification_report(test.suitable, test.score >= threshold, output_dict=True, zero_division=0)["1"]
    trees = []
    for predictor in model.estimators_:
        tree = predictor.tree_
        probabilities = tree.value[:, 0, 1] / tree.value[:, 0, :].sum(axis=1)
        trees.append(np.column_stack((tree.feature, tree.threshold.round(9), tree.children_left,
                                     tree.children_right, probabilities.round(9))).tolist())
    metrics = dict(split_sizes=frame.split.value_counts().to_dict(), threshold=round(float(threshold), 3),
                   precision=scores["precision"], recall=scores["recall"], f1=scores["f1-score"],
                   ranking=forest_metrics, rule_score_proxy=ranking(baseline))
    return dict(features=FEATURES, trees=trees), metrics


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True, help="Staging directory for review before manual promotion")
    parser.add_argument("--chat-v2", action="store_true", help="Train v2 chat and preserve the v1 workout model")
    args = parser.parse_args()
    if args.output.resolve() == AI:
        parser.error("Train into a staging directory and promote reviewed files separately.")
    if args.chat_v2:
        names = ["fitness", "application", "intents"]
        knowledge = [item for item in read("fitness", 2) + read("application", 2) if item["approval"] == "approved"]
        chat, metrics = chat_model(knowledge, 2)
        model = json.loads((AI / "models" / "arangco.v1.json").read_text(encoding="utf-8"))
        evaluation = json.loads((AI / "evaluation" / "arangco.v1.json").read_text(encoding="utf-8"))
        model.update(version="arangco-v2", chat=chat)
        artifact = args.output / "models" / "arangco.v2.json"
        write(artifact, model, compact=True)
        for name in names:
            evaluation["datasets"].pop(f"{name}.v1.json")
            dataset = AI / "datasets" / f"{name}.v2.json"
            evaluation["datasets"][dataset.name] = hashlib.sha256(dataset.read_bytes()).hexdigest()
            evaluation["counts"][name] = len(read(name, 2))
        evaluation.update(version="arangco-v2", chat=metrics, sklearn=sklearn.__version__,
                          model_sha256=hashlib.sha256(artifact.read_bytes()).hexdigest())
        write(args.output / "evaluation" / "arangco.v2.json", evaluation)
        print(json.dumps({"counts": evaluation["counts"], "chat": metrics}))
        return
    exercises = extract_exercises()
    rows = workout_data()
    for name, data in [("exercise", exercises), ("workout", rows)]:
        write(args.output / "datasets" / f"{name}.v1.json", data, compact=True)
    knowledge = [item for item in read("fitness") + read("application") if item["approval"] == "approved"]
    chat, chat_metrics = chat_model(knowledge)
    workout, workout_metrics = workout_model(rows)
    artifact = dict(version=VERSION, chat=chat, workout=workout)
    write(args.output / "models" / "arangco.v1.json", artifact, compact=True)
    files = [AI / "datasets" / f"{name}.v1.json" for name in ["fitness", "application", "intents"]]
    files += [args.output / "datasets" / f"{name}.v1.json" for name in ["exercise", "workout"]]
    hashes = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in files}
    model_hash = hashlib.sha256((args.output / "models" / "arangco.v1.json").read_bytes()).hexdigest()
    evaluation = dict(version=VERSION, seed=SEED, sklearn=sklearn.__version__, datasets=hashes, model_sha256=model_hash,
                      counts=dict(exercise=len(exercises), fitness=len(read("fitness")), intents=len(read("intents")),
                                  workout=len(rows), application=len(read("application"))),
                      chat=chat_metrics, workout=workout_metrics)
    write(args.output / "evaluation" / "arangco.v1.json", evaluation)
    print(json.dumps({"counts": evaluation["counts"], "chat_accuracy": chat_metrics["accuracy"],
                      "retrieval_accuracy": chat_metrics["retrieval_accuracy"], "workout": workout_metrics}))


if __name__ == "__main__":
    main()

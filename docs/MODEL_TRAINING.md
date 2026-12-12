# Reproduce and promote a model release

Run from the project root with Python 3.13 and Node.js 22 or later.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ai/requirements.txt
.\.venv\Scripts\python.exe ai/training/train.py --output .venv/arangco-candidate
```

The script validates distinct intent rows and rejects near-duplicate text across split boundaries. It checks unique exercise IDs and required training data, extracts catalog rows, builds the synthetic recommendation records, fits both models, calibrates thresholds on validation data, and evaluates test data. The offline seed is 41. Workout splits group all candidates for a profile together. The intent splits are independently worded and pinned in the dataset.

The synthetic suitability rubric uses compatible equipment and difficulty, suitable use of the time budget, recent muscle overlap and training frequency, and conservative volume and cardio targets by objective and experience. The forest receives the feature order recorded in its artifact. The production rules enforce eligibility before ranking.

Review the candidate metrics and class report against the active release. Check new knowledge entries for evidence, rights, and expected route behavior. Promote the reviewed JSON across `ai/datasets`, `ai/models`, and `ai/evaluation`, set the model hash and version in `ai/models/active.json`, then run the Node comparison and `npm test`. Restart the app to load the approved artifacts. Restore the prior matching dataset, model, evaluation, and activation files to roll back.

```powershell
node ai/training/evaluate-runtime.js
npm.cmd test
```

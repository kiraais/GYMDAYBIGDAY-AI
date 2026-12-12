# Recommendation engine and ARANGCO AI

The Express API ranks compatible workout candidates and answers supported chat questions with local inference. See the [architecture](AI_ARCHITECTURE.md), [dataset provenance](DATASET_SOURCES.md), [training workflow](MODEL_TRAINING.md), and [evaluation](MODEL_EVALUATION.md).

The rule engine still controls equipment, experience, duration, profile exclusions, diversity, and rotation. It generates explanations from the selected workout and profile preferences. The trained model only changes candidate order. Existing recommendation history is retained.

ARANGCO AI uses approved fitness and application knowledge and queries personal records only with the signed-in user's Supabase session. The admin chat can answer general questions without personal database readers.

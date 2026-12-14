# ARANGCO v1 evaluation

| Check | Result |
| --- | --- |
| Intent holdout | 31 questions, 83.9% accuracy, 85.5% macro F1, 89.3% macro precision, 85.7% macro recall |
| Intent abstention | 93.5% coverage and 86.2% accuracy among accepted predictions |
| Out-of-scope intent | 2 of 3 held-out out-of-scope prompts explicitly declined as out of scope |
| Knowledge retrieval | 6 of 6 labeled held-out retrieval cases, including an abstention case |
| Synthetic workout classification | 360 grouped test candidate rows, 87.5% precision, 98.6% recall, 92.7% F1 |
| Synthetic ranking | 45.2% precision@3 and 0.770 NDCG@3 versus 40.7% and 0.596 for the explicit rule-score proxy |
| Actual candidate generator and rotation | 45 held-out synthetic profiles, 86.7% precision@3 and 0.867 NDCG@3 for both forest and rule ordering. Mean exercise-set diversity was 0.231 for the forest and 0.212 for rule ordering. Both had 100% duration and equipment compliance and no immediate repeated signatures. |

The full confusion matrix, intent-level report, split sizes, and SHA-256 hashes are in [the evaluation artifact](../ai/evaluation/arangco.v1.json). The runtime comparison is reproducible with `node ai/training/evaluate-runtime.js`. Recommendation scores measure agreement with project-authored synthetic labels. The small English answer and retrieval checks are regression evidence, with generalization and real-world workout outcomes still unevaluated.

## ARANGCO v2 chat evaluation

The independent V5 holdout had 35 English intent questions, 30 correct (85.7%), and macro F1 of 87.3%. The validation-selected threshold accepted 34 of 35 predictions. All nine held-out retrieval checks passed. V1 used a different holdout, so its accuracy is not a direct comparison. The Random Forest is structurally identical to v1. The 45-profile runtime ranking check again reported 100% duration and equipment compliance. Run ai/training/train.py with --chat-v2 and a staging --output directory to reproduce the candidate.

## RAG offline retrieval check

Eight manually labeled paraphrases, separate from training, were evaluated with one target per query. The original routed retriever scored precision@5 0.175, recall@5 0.875, and MRR@5 0.875. The cross-topic lexical retriever scored 0.200, 1.000, and 0.90625, respectively. Empty slots count toward the precision@5 denominator. This small comparison does not measure semantic retrieval, hybrid live quality, generated claims, latency, or Gemini usage. The existing Random Forest runtime comparison executed over 45 synthetic profiles, retaining 100% equipment and duration compliance.

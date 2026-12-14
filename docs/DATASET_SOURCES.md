# ARANGCO AI dataset sources

| Dataset | Records | Collection and review |
| --- | ---: | --- |
| Exercise v1 | 77 | Extracted from repository seeds 03, 06, and 08. Slugs are stable identifiers, and muscle links and equipment IDs match the project. Goal tags are project heuristics. The records are catalog-verified, with clinical review outside this release. |
| Fitness knowledge v1 | 11 | Project-written paraphrases checked against the source listed on each row. Entries include publication year, reviewer date, rights notes, and approval status. |
| Intent v1 | 186 | Manually authored English questions with explicit intent labels. Includes ambiguity, out-of-scope requests, and private-data request examples without real account data. |
| Workout v1 | 2,400 | Seeded synthetic candidate/profile pairs across 300 unique profile groups. Positive and negative labels follow the documented rule rubric. The dataset contains zero actual users or measured outcomes. |
| Application knowledge v1 | 11 | Project-authored entries checked against the current HTML, browser routes, and Express workflows. The current Profile page displays initials and offers no photo upload. |

Fitness entries use the [WHO activity guidelines](https://www.who.int/europe/publications/i/item/9789240014886) (2020), [CDC activity intensity guide](https://www.cdc.gov/physical-activity-basics/measuring/index.html) and [CDC healthy weight guidance](https://www.cdc.gov/healthy-weight-growth/losing-weight/), and the [ACSM resistance-training position stand](https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/) (2026). Sources retain their respective rights. The repository stores original short paraphrases and attribution. Collection did not import photographs, third-party exercise instructions, or external bulk datasets.

English is the only evaluated language in this release. The larger exercise, knowledge, and multilingual targets require verified sources and additional review. Only approved knowledge is included in the release retrieval index. Personal records are queried at request time with the signed-in member’s session and stay outside every training dataset.

## V5 chat release

The v2 chat datasets preserve the original v1 files. The revision adds 16 project-authored intent examples, three workflow entries verified against the app, and an original paraphrase of [CDC activity intensity examples](https://www.cdc.gov/physical-activity-basics/measuring/index.html). The exercise and workout datasets remain v1. No member records were used.

## RAG corpus

ARANGCO v2 supplies 26 approved fitness and application entries. The independent rag-application.v1 supplement adds three repository-verified workflows covering reset links, exercise exclusions, and conversation controls. The combined set produces 29 chunks. Existing source titles, URLs, approval, and review dates are preserved. Existing fitness topics include strength, training frequency, nutrition, recovery, cardio, and weight management. Detailed anatomy and condition-specific advice have limited coverage. Workout exclusions are applied by the existing catalog rules.

# ARANGCO retrieval and generation

Express receives up to nine alternating chat messages. The existing intent model and deterministic routes answer recognized questions, resolve supported follow-ups, and read personal records through the caller's Supabase session. Workout recommendations retain profile constraints and the Random Forest ranker.

Questions that need more evidence go through lexical overlap across approved bundled chunks and, when configured, a Gemini text query embedding. Supabase searches approved 768-dimensional vectors using exact cosine similarity. The RPC constrains results by release, embedding model, optional topic, and similarity threshold. The application combines ranks by reciprocal rank, deduplicates by content hash, and takes up to five chunks by default. The local intent path retains TF-IDF, logistic regression, and TF-IDF cosine retrieval.

Gemini receives a bounded question and retrieved text for synthesis. Generated citations must refer to the selected evidence. The UI displays links from stored source metadata. The citation check validates identifiers. Human evaluation is still needed to establish claim-level faithfulness. If the model is unavailable or returns invalid citations, ARANGCO returns approved excerpts. General questions with no evidence can use Gemini with a general guidance label. Personal queries keep their database records local.

The Admin **Knowledge** tab stages and reviews shared chunks, reports indexing status, and tracks process-local retrieval outcomes. It records counts without storing raw questions. Documents are untrusted model input and generated replies never become knowledge automatically. Database approvals govern the vector index. The approved bundled release is maintained in Git and available as an offline fallback.

[RAG tutorial](https://www.anaconda.com/blog/how-to-build-a-retrieval-augmented-generation-chatbot) · [Gemini text embeddings](https://ai.google.dev/gemini-api/docs/embeddings) · [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector)

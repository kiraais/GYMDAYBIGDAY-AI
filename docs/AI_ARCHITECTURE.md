# Local AI architecture

Express loads a checked-in JSON model artifact once at startup. Python with Pandas, NumPy, and scikit-learn is used for offline training and evaluation. Node implements TF-IDF transforms, Logistic Regression softmax, cosine retrieval, and Random Forest traversal using the exported parameters.

| Path | Behavior |
| --- | --- |
| Member chat | Classifies the question, abstains below its validation threshold, and retrieves approved knowledge or uses a fixed response template. Personal answers use only the authorized Supabase reads required by the request. |
| Admin chat | Uses the same classifier and general knowledge through the protected admin API. Member-data readers are unavailable on this path. |
| Recommendations and week fill | Build compatible plans with the existing rules, reorder the candidates with the local forest, then apply existing batch rotation or save the selected week. The model cannot add, modify, or make an ineligible movement eligible. |
| Admin Models tab | Shows the active version, dataset counts, evaluation summaries, and artifact hash. Dataset review and release promotion are offline maintainer operations. |

Express checks the model and dataset hashes against the evaluation manifest and the manually selected activation hash. This detects artifact mismatch and supports rollback through version control. Hashes do not authenticate repository writers, and the workflow uses no blockchain or separate audit service.

Node JSON inference keeps deployment on the existing Render service and adds no runtime model package. A FastAPI deployment would add a second service or process and Python runtime memory. ONNX could support a larger model but introduces a runtime package and conversion steps for this small model set. Render lists a 512 MB RAM free web service, so the deployment uses compact exports. Hosted memory remains to be measured. [Render pricing](https://render.com/pricing)

If the release cannot be loaded, recommendations and week fill retain rule ordering. Chat returns an explicit unavailable status. The browser retains chat history across navigation for the current session and clears it on sign-out.

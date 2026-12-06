# Re-test Queue

Re-test Queue gives a QA lead a short weekly list of recently closed Jira issues that are most likely to be reopened, sized to the number of issues they can re-test, with the reasons for each. This folder holds the data pipeline and the model. The Forge app is not built yet.

## Data

The model is trained on the Public Jira Dataset (Montgomery, Lüders and Maalej, MSR 2022, https://doi.org/10.5281/zenodo.5882881), which holds 2,686,282 issues from 16 public Jira servers. The MongoDB dump was restored locally and only issue fields, comment times and the relevant changelog entries were extracted to Parquet.

A close is a changelog entry that sets the resolution from empty to a value. A reopen is a later entry that clears the resolution or moves the issue to a Reopened status. Every close is one row, and its features use only the changelog and comments up to the moment of closing, so values such as priority and description length are rolled back to what they were then.

## Label and evaluation

The list for a week is made at the end of that week (Sunday midnight UTC) from the issues closed during it. Issues already reopened by then are left out, because a QA lead would no longer see them as closed. An issue counts as reopened if it is reopened within 30 days of being closed. Across the data, 73 percent of reopens that happen within a year happen within 30 days, and 42 percent happen within a day, which is why issues reopened before the list is made are removed rather than counted as easy catches. Closes with less than 37 days of data after them are dropped.

Projects with at least 500 closes and 50 reopens across all resolutions are used, which gives 142 projects. Projects are split into five groups, and each group is scored by a model trained only on the other four, so no project is in both training and testing.

Only issues closed with a resolution that means the work was done are listed, trained on and evaluated: Fixed, Done, Complete, Implemented, Resolved and Partially Completed. Closes such as Incomplete, Timed Out, Awaiting Response, Duplicate or Won't Fix are left out because there is no fix for QA to re-test, and many of them are reopened only because the reporter replied. This leaves 912,179 closes and 20,966 reopens in the same 142 projects and the same five groups.

The main measure is recall at list size k: over all weeks of a held-out project, the share of reopens that were in that week's top k. It is compared with the expected recall of a random list of the same size from the same week's work-done closes. Intervals are 95 percent bootstrap intervals over weeks within a project, and over projects for the pooled figures. A project gets a list only if the lower end of the interval for the difference between the model and random is above zero.

## Results on held-out projects

| List size | Recall, pooled [95% CI] | Random list [95% CI] | Projects beating random |
|---|---|---|---|
| 5 per week | 38.5% [33.1 to 45.7] | 32.3% [27.4 to 39.0] | 65 of 142 |
| 10 per week | 57.7% [50.5 to 66.4] | 51.5% [44.6 to 60.2] | 66 of 142 |

The gain over a random list is small, about six percentage points, and fewer than half of the projects get a list. The median project AUC is 0.59. Before the restriction, when every resolution was included, the top 5 caught 28.3 percent against 19.6 percent for random and 95 projects beat random, but most of that gain came from telling apart resolutions such as Duplicate and Awaiting Response, which is not useful for re-testing. Tagra et al. (2022) also found that few Jira projects reach an AUC of 0.7 once leakage is removed. Per-project figures are in results/per_project.csv and the summary is in results/summary.json; 115 of the 142 projects have at least 50 work-done reopens.

The strongest remaining signals are the issue type (bugs are reopened more often), how long the issue sat untouched before it was closed (long idle closes are reopened less), and the priority.

## Model and JavaScript export

The model is a logistic regression on 15 numeric and binary features (log-scaled counts) and one-hot issue type, priority and resolution. The reasons shown for an issue are the features that push its score up the most. The fitted model is exported to results/model.json as means, scales and coefficients. js/score.js scores and ranks issues from that file in plain JavaScript, and js/parity.mjs checks it against Python on 300 held-out closes; the largest difference in the score is about 1e-9.

## Running it

```
pip install -r requirements.txt
python -m retest_queue.extract          # needs the dump restored in a local mongod
python -m retest_queue.features
python -m retest_queue.train
node js/parity.mjs
```

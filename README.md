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

## Features

Every feature uses only what was recorded before the close.

- The issue itself: issue type, priority and resolution; days open; days since anyone last touched it; earlier reopens; comments, comment length and people involved; status changes, reassignments, attachments, issue links, fix version changes and all field changes over the issue's life.
- Activity just before the close: comments, status changes and field changes in the seven days before closing.
- History: the past reopen rate of the issue's reporter, its assignee, its components (the highest of them) and the project over the last 365 days. A past close only counts once its 30-day outcome is known, so for a close at time t only closes from before t minus 30 days are used. Rates for people and components with few past closes are pulled toward the project rate (10 pseudo-closes), and the project rate is pulled toward 3 percent.

Two gaps in the data limit these features. The dataset has no development information, so linked commits and pull requests are not used. Components are only known for an issue when they were changed in the changelog, which covers 12 percent of closes; the rest fall back to the project rate. In a live Jira site the current components are available directly.

## Results on held-out projects

| List size | Recall, pooled [95% CI] | Random list [95% CI] | Projects beating random |
|---|---|---|---|
| 5 per week | 40.5% [35.2 to 47.5] | 32.3% [27.4 to 39.0] | 77 of 142 |
| 10 per week | 59.5% [52.6 to 68.1] | 51.5% [44.6 to 60.2] | 81 of 142 |

The median project AUC is 0.62 (0.72 when all projects are pooled). Without the history and recent-activity features, the same evaluation gave 38.5 percent at k=5 and 57.7 percent at k=10, with 65 and 66 projects beating random and a median AUC of 0.59. Before the restriction to work-done closes, the top 5 caught 28.3 percent against 19.6 percent for random, but most of that gain came from telling apart resolutions such as Duplicate and Awaiting Response, which is not useful for re-testing.

The gain over a random list is about eight percentage points, and a little under half of the projects would get no list. Tagra et al. (2022) also found that few Jira projects reach an AUC of 0.7 once leakage is removed. Gradient boosted trees on the same features and folds gave the same result (40.5 percent at k=5 and 59.7 percent at k=10, 81 and 77 projects beating random, median AUC 0.62), so the simpler logistic regression is kept. Per-project figures are in results/per_project.csv and the summary is in results/summary.json.

The two intervals in the table overlap, but they are not independent, because the model and the random list are scored on the same weeks. The paired gain (model recall minus random recall), bootstrapped over held-out projects, is 8.3 percentage points [7.5 to 9.2] at k=5 and 8.0 [7.3 to 8.8] at k=10, and both intervals exclude zero (python -m retest_queue.paired, results in results/paired_gain.json).

On the projects that beat random (77 at k=5, 81 at k=10), the mean gain per project is 12.1 points at k=5 and 10.9 at k=10. That figure is optimistic, because those projects were picked using the same weeks it is measured on. In use, the app would decide from a project's own earlier weeks instead. Simulating this, each project's earlier half of weeks decides whether it gets a list and the later half is measured: 61 projects pass at k=5 and their later-half gain is 9.2 points [7.9 to 10.6], against 8.5 for all projects; at k=10, 65 pass and gain 8.7 [7.4 to 10.0], against 7.6 for all projects.

The app's default list size is 10, because on the held-out projects more of them beat random at k=10 (81 of 142) than at k=5 (77 of 142).

The strongest signals are the assignee's past reopen rate, how long the issue sat untouched before it was closed (long idle closes are reopened less), whether it is a bug, how much discussion and editing it had, and the reporter's past reopen rate.

## Model and JavaScript export

The model is a logistic regression on log-scaled counts, the four history rates, two yes or no features, and one-hot issue type, priority and resolution. The reasons shown for an issue are the features that push its score up the most. The fitted model is exported to results/model.json as means, scales and coefficients, together with the history settings. js/score.js scores and ranks issues from that file in plain JavaScript, and js/parity.mjs checks it against Python on 300 held-out closes; the largest difference in the score is about 1e-9.

js/features.js computes every feature from Jira REST data. One issue with its changelog and comments gives all issue and recent-activity features; in Jira Cloud the changelog and comments are paged, so long issues need extra calls to the changelog and comment endpoints. The history rates need extra calls: a JQL search for the project's issues resolved in the last 365 days plus 30 days, with their changelogs, to find which past closes were reopened within 30 days. That search is shared by every issue in the weekly list, so it is a cost per project per week rather than per issue. js/feature_parity.mjs checks the feature builder against Python on every close of one real project (Apache DELTASPIKE, 1,492 closes), rebuilt into Jira API form by python -m retest_queue.feature_parity, and fails on any difference. Events that share a timestamp, such as the resolution and status items of one changelog entry, are all counted, and a resolution change and a move to Reopened at the same moment count as one reopen.

## Running it

```
pip install -r requirements.txt
python -m retest_queue.extract          # needs the dump restored in a local mongod
python -m retest_queue.features
python -m retest_queue.train
node js/parity.mjs
python -m retest_queue.feature_parity
node js/feature_parity.mjs
```

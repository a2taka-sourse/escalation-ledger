# Prospective forecasts, frozen 2026-11-25

Written before the numbers were computed. The 216-crisis holdout has been used six times, so further model changes cannot be judged
fairly on it. These forecasts are about events that have not happened yet.

## What is forecast
- 12 directed pairs (`pairs.json`). The list was chosen by hand as well-known flashpoints with no full-scale war assumed at freeze; it is
  not a random sample, and Russia-Ukraine is left out because that war is ongoing.
- For each pair, P(full-scale war, ICB VIOL = 4) in a hypothetical crisis, under two triggers: a violent act (primary, scored) and a
  non-violent show of force (reported, not scored).
- Models: v3 (shipped), v2 (previous), and the constant training base rate 0.193.
- The coded attributes of each state were filled in by hand by an AI assistant (Claude) from general knowledge, without a second coder.
  They are part of the frozen file; errors in them are errors of the forecast.

## Window and resolution
- Window: events starting 2026-11-26 to 2027-12-31. Fighting already under way at freeze does not count.
- A pair is **scored** if UCDP records at least 25 battle-related deaths in state-based fighting between the two governments from events
  starting in the window (either direction). Pairs below that are not scored.
- Outcome **war = 1** if those deaths reach 1,000 within 12 months of the first such event, else 0. This is a proxy: ICB's
  "full-scale war" is a coder's judgement, not a death count.
- Final check with the UCDP releases available on 2029-06-30.

## Scoring
Brier score and log score of the violent-trigger forecasts over the scored pairs, for v3, v2 and the base rate. All forecasts are kept
and reported, whatever the result. No model is refitted for this test.

## What this can and cannot show
Probably very few pairs will be scored, possibly none. That would not be evidence for or against the model, and a handful of outcomes
cannot separate v3 from v2. The point is that the numbers are fixed before the events.

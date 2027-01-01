-- Data Studio, Station namespace, object "midnight". Read only.
-- The Worker resets daily counts on first contact, not on a background timer.
SELECT date('now') AS day,
       lifetime AS lifetimeCalls,
       CASE WHEN day = date('now') THEN calls ELSE 0 END AS dailyCalls,
       CASE WHEN day = date('now') THEN turns ELSE 0 END AS dailyTurns,
       coalesce(responses, 0) AS modelResponses,
       coalesce(samples, 0) AS measuredResponses,
       nullif(peak, 0) AS maxObservedInputTokens
FROM limits LEFT JOIN inference USING (id)
WHERE id = 1;

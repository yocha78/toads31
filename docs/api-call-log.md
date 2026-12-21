# API call log

Every API call writes one line to the API function's log in AWS (CloudWatch Logs, kept 14 days), for usage reports after a tournament. It holds no names, tokens or IP addresses.

```json
{"log":"call","route":"POST /tournaments/{id}/tables/{n}/play","status":200,"ms":24,"id":"YHSBWD","table":"1","op":"turn"}
```

| Field | What it is |
| --- | --- |
| `route` | The method and address, as in `backend/template.yaml` |
| `status` | The answer code (200, 404, 409…) |
| `ms` | Time taken inside the function |
| `id` | The tournament code, player id, game id or screen code in the address, if any |
| `table` | The table number, for table routes |
| `poll` / `same` | A `?since=` poll, and `same` when it found nothing new |
| `op` | For scoring: `start`, `turn`, `undo` or `undoWin` |

## Reading it

AWS console, region **Europe (London) eu-west-2** → **CloudWatch** → **Logs Insights** → pick the log group `/aws/lambda/toads31-ApiFunction-…` (live; the test one starts `toads31-test-`), set the time range, and run a query.

Calls by route:

```
filter log = "call" | stats count(*) as calls, avg(ms) as avgMs by route | sort calls desc
```

Scoring changes, undos included:

```
filter log = "call" and ispresent(op) | stats count(*) as n by op, status
```

Errors:

```
filter log = "call" and status >= 400 | stats count(*) as n by route, status | sort n desc
```

Most viewed player stats:

```
filter route = "GET /players/{id}/stats" | stats count(*) as views by id | sort views desc
```

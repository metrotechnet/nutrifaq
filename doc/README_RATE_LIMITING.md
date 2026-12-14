# Rate limiting notes

Chat requests to `/query` and `/query_debug` share a rolling limit of 30 requests per hour per conversation. The API returns HTTP 429 and a `Retry-After` header when the limit is reached. There is no daily or IP-based limit, and other endpoints are not limited.

The client must retain and send the `session_id` returned in the first streaming response. Starting or resetting a conversation creates a new allowance. Sessions and counters are in memory per process and reset on restart; multiple workers require shared session storage for consistent enforcement. Conversation IDs are client-supplied, so this is not a security boundary.

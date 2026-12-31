# HTTP Client with Play ID

Use `HttpClientFactory` to create HTTP clients with automatic `x-play-id` header for parallel test isolation.

```csharp
using Bitwarden.Core.Utilities;

var client = HttpClientFactory.CreateRestClient(baseUrl);
var httpClient = HttpClientFactory.CreateHttpClient(baseUrl);
var playId = HttpClientFactory.PlayId;
```

Direct instantiation (`new RestClient()` or `new HttpClient()`) is blocked by compiler (RS0030).

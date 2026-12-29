# Same rules for Cloudflare's free plan. Not applied: there is no public domain.
#
# Free plan limits: 5 custom rules, 1 rate rule by IP with a 10 s window.
terraform {
  required_providers {
    cloudflare = { source = "cloudflare/cloudflare", version = "~> 5.0" }
  }
}

variable "zone_id" { type = string }
variable "origin" {
  type        = string
  description = "For example https://studio.example.com"
}

# Token comes from CLOUDFLARE_API_TOKEN.
provider "cloudflare" {}

resource "cloudflare_ruleset" "custom" {
  zone_id = var.zone_id
  name    = "studio custom rules"
  kind    = "zone"
  phase   = "http_request_firewall_custom"
  rules = [
    {
      ref         = "private-paths"
      description = "Paths that must never be public"
      expression  = "starts_with(http.request.uri.path, \"/metrics\") or http.request.uri.path contains \"/.\" or ends_with(http.request.uri.path, \".map\")"
      action      = "block"
    },
    {
      ref         = "methods"
      description = "Only the methods the app uses"
      expression  = "not http.request.method in {\"GET\" \"HEAD\" \"POST\"}"
      action      = "block"
    },
    {
      ref         = "other-sites"
      description = "Writes must come from our own page"
      expression  = "http.request.method eq \"POST\" and starts_with(http.request.uri.path, \"/api/\") and http.request.uri.path ne \"/api/csp-report\" and not any(http.request.headers[\"origin\"][*] eq \"${var.origin}\")"
      action      = "block"
    },
    {
      ref         = "named-crawlers"
      description = "AI crawlers that say who they are"
      expression  = "starts_with(http.request.uri.path, \"/api/\") and (http.user_agent contains \"GPTBot\" or http.user_agent contains \"ClaudeBot\" or http.user_agent contains \"CCBot\" or http.user_agent contains \"Bytespider\" or http.user_agent contains \"PerplexityBot\")"
      action      = "block"
    },
    {
      ref         = "tools-on-the-page"
      description = "Scripts that open the page get a challenge. Never on /api/: a fetch cannot answer one"
      expression  = "http.request.uri.path eq \"/\" and (http.user_agent eq \"\" or http.user_agent contains \"python\" or http.user_agent contains \"curl\" or http.user_agent contains \"Headless\")"
      action      = "managed_challenge"
    },
  ]
}

# The only rate rule. Limits per account stay in the API.
resource "cloudflare_ruleset" "rate" {
  zone_id = var.zone_id
  name    = "studio rate rule"
  kind    = "zone"
  phase   = "http_ratelimit"
  rules = [{
    ref         = "template-library"
    description = "Bulk reading of the template library"
    expression  = "starts_with(http.request.uri.path, \"/api/templates\")"
    action      = "block"
    ratelimit = {
      characteristics     = ["ip.src", "cf.colo.id"]
      period              = 10
      requests_per_period = 15
      mitigation_timeout  = 10
    }
  }]
}

resource "cloudflare_bot_management" "bots" {
  zone_id    = var.zone_id
  fight_mode = true
}

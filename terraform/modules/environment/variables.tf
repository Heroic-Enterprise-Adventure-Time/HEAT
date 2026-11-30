# What one environment needs from its root: a name, the environment's
# per-environment literals (decision 0016), the functions from manifest.json,
# and what the account's base provides. The root under
# terraform/environment/<name> supplies these; the account id reaches this
# module only inside the boundary ARN.

variable "name_prefix" {
  description = "The prefix of every named resource: heat-sb<issue> for a sandbox stack, heat-dev and heat-prod for the permanent environments. Inside the account's resource prefix that the bootstrap boundary allows."
  type        = string

  validation {
    condition     = can(regex("^heat-[a-z0-9-]+$", var.name_prefix))
    error_message = "name_prefix must start with heat- and contain only lower-case letters, digits and hyphens."
  }
}

variable "functions" {
  description = "The functions of manifest.json, keyed by name: the exported handler, memory, timeout, whether only a sandbox stack deploys it, what its role may reach (access: hub, grant or migrate; docs/standards/typescript.md, rule 35), and HTTP routes, each route integrated with the function's live alias or the alias it names. The root passes jsondecode(file(manifest.json)).functions; nothing declares a function or route anywhere else (docs/standards/typescript.md, rule 4). A function marked sandboxOnly is left out unless sandbox_only_functions is true."
  type = map(object({
    export         = string
    memoryMb       = number
    timeoutSeconds = number
    sandboxOnly    = optional(bool, false)
    access         = string
    http = list(object({
      method = string
      path   = string
      alias  = optional(string, "live")
    }))
  }))

  validation {
    condition     = alltrue(flatten([for fn in var.functions : [for route in fn.http : contains(["live", "previous"], route.alias)]]))
    error_message = "a route's alias must be live or previous."
  }

  validation {
    condition     = alltrue([for fn in var.functions : contains(["hub", "grant", "migrate"], fn.access)])
    error_message = "a function's access must be hub, grant or migrate."
  }

  # The grant writes into a camp outside the hub, which only a sandbox stack
  # may have (decision 0067).
  validation {
    condition     = alltrue([for fn in var.functions : fn.access != "grant" || fn.sandboxOnly])
    error_message = "a function whose access is grant must be sandboxOnly."
  }
}

variable "sandbox_only_functions" {
  description = "Whether the functions manifest.json marks sandboxOnly are deployed, with their routes and roles (decision 0067): true in the sandbox root alone, so that a sandbox stack has the playtest function's grant and dev and prod have no function, route or permission of it, whatever a client sends. Refused for any stack whose name_prefix is not a sandbox stack's, heat-sb<issue>."
  type        = bool

  validation {
    condition     = !var.sandbox_only_functions || can(regex("^heat-sb[0-9]+$", var.name_prefix))
    error_message = "sandbox_only_functions is for a sandbox stack alone: name_prefix must be heat-sb<issue>."
  }
}

variable "dist_dir" {
  description = "The directory scripts/bundle.mjs writes to, holding one subdirectory per function with its index.mjs. The module zips each subdirectory."
  type        = string
}

variable "user_pool_id" {
  description = "The account's shared user pool (terraform/modules/base): the token issuer the JWT authorizer verifies against."
  type        = string
}

variable "app_client_id" {
  description = "The base's ci app client, the password-flow client the end-to-end tests sign in with: an audience the JWT authorizer accepts beside the stack's own browser client (sign_in.tf), and the parameter app_client_id. null where the base has no ci client (prod, Issue-41): the browser client is then the only audience and the parameter is not written."
  type        = string
  nullable    = true
}

variable "login_host" {
  description = "The pool's managed login host, https://auth.<zone name> (terraform/modules/login-domain): where the browser client sends a player to sign in, and what config.json carries to the client."
  type        = string

  validation {
    condition     = can(regex("^https://auth\\.([a-z0-9-]+\\.)+dcg-games\\.com$", var.login_host))
    error_message = "login_host must be https://auth.<zone name> under dcg-games.com."
  }
}

variable "extra_callback_urls" {
  description = "Callback and sign-out URLs of the browser client beside https://<hostname>: [\"http://localhost:4200\"] for a sandbox stack, so that the Angular dev server on a laptop signs in to a real stack (decision 0018); none for dev and prod, whose records are players' and are never reached from a laptop."
  type        = list(string)

  validation {
    condition     = alltrue([for u in var.extra_callback_urls : can(regex("^https?://", u))])
    error_message = "every extra callback URL must start with http:// or https://."
  }
}

variable "password_sign_in" {
  description = "Whether the browser client also offers the pool's own email and password sign-in beside Google (Issue-86): true in a sandbox stack, so that the test users of the base can sign in from the agent's session browser without Google; false in dev and prod, where every player arrives through Google. The pool keeps administrator-only creation and recovery either way (decision 0022), so the form is a sign-in form and nothing else."
  type        = bool
}

variable "app_version" {
  description = "The deploy's version: the commit the workflow deployed, TF_VAR_app_version from github.sha (decision 0030). Set on every function as HEAT_VERSION, stamped by the hub on every adventure it starts, and returned as an output that the publish step writes into config.json, so the client and the hub of one deploy carry the same value. A local plan passes the worktree's HEAD (docs/process/development.md, rule 6)."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{40}$", var.app_version))
    error_message = "app_version must be a full 40-character commit hash."
  }
}

variable "alarm_email" {
  description = "Where the environment's alarms notify (alarms.tf): an SNS topic with this address subscribed, one email per alarm state change. null, and no topic or alarm is created: a sandbox stack lives as long as its branch and nobody is on call for it. dev and prod pass the address from their GitHub environment's variable HEAT_ALARM_EMAIL, never from a committed file (decision 0016)."
  type        = string
  nullable    = true

  validation {
    condition     = var.alarm_email == null || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alarm_email))
    error_message = "alarm_email must be null or an email address."
  }
}

variable "permissions_boundary_arn" {
  description = "The bootstrap boundary of this account, which every role this module creates must carry (decision 0019): arn:aws:iam::<account>:policy/heat-<environment>-boundary, which the root builds from the account id."
  type        = string

  # The name is the bootstrap module's, heat-<its environment>-boundary. A
  # role created with any other boundary is one the bootstrap boundary
  # refuses at the apply, so the typo is refused here, at the plan.
  validation {
    condition     = can(regex("^arn:aws:iam::[0-9]{12}:policy/heat-(sandbox|dev|prod)-boundary$", var.permissions_boundary_arn))
    error_message = "permissions_boundary_arn must be arn:aws:iam::<12-digit account id>:policy/heat-<sandbox, dev or prod>-boundary."
  }
}

variable "log_retention_days" {
  description = "Retention of every log group this module creates: the functions' and the API's access log."
  type        = number
}

variable "point_in_time_recovery" {
  description = "Point-in-time recovery on both tables: off in a sandbox stack, on in dev and prod."
  type        = bool
}

variable "deletion_protection" {
  description = "Deletion protection on both tables: off in a sandbox stack, which its branch's deletion destroys, on in dev and prod."
  type        = bool
}

variable "throttling_rate_limit" {
  description = "The HTTP API's steady-state request rate per second, across every route. With the account's Lambda concurrency it is the environment's kill switch for a runaway caller."
  type        = number
}

variable "throttling_burst_limit" {
  description = "The HTTP API's burst above the rate limit."
  type        = number
}

variable "log_level" {
  description = "POWERTOOLS_LOG_LEVEL for every function. No root sets it: INFO, Powertools' own default, in every environment."
  type        = string
  default     = "INFO"

  # The seven levels of the Logger's "Log levels" table; the same page's
  # settings table leaves TRACE out of the variable's allowed values, which
  # the level table and the logger's own constants, at 2.36.0, do not
  # (Powertools for AWS Lambda (TypeScript), "Logger", read 2026-11-27).
  validation {
    condition     = contains(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "CRITICAL", "SILENT"], var.log_level)
    error_message = "log_level must be TRACE, DEBUG, INFO, WARN, ERROR, CRITICAL or SILENT."
  }
}

variable "hostname" {
  description = "The environment's one hostname, a CloudFront distribution in front of the client bucket and the HTTP API: <issue>.heat-sb.dcg-games.com for a sandbox stack, heat-dev.dcg-games.com, heat.dcg-games.com (decisions 0015 and 0018). Under the base's zone and covered by its certificate."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9-]+\\.)+dcg-games\\.com$", var.hostname))
    error_message = "hostname must be a name under dcg-games.com, without a trailing dot."
  }
}

variable "zone_id" {
  description = "The account's hosted zone (terraform/modules/base), where the hostname's records are written."
  type        = string
}

variable "certificate_arn" {
  description = "The account's certificate for the zone name and its wildcard, in us-east-1 (terraform/modules/base), which the distribution serves."
  type        = string
}

variable "price_class" {
  description = "The distribution's price class: PriceClass_100 in every environment today."
  type        = string

  validation {
    condition     = contains(["PriceClass_100", "PriceClass_200", "PriceClass_All"], var.price_class)
    error_message = "price_class must be PriceClass_100, PriceClass_200 or PriceClass_All."
  }
}

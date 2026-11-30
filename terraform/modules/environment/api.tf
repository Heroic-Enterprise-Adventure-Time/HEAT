# The HTTP API: the manifest's routes, each behind one JWT authorizer that
# verifies the shared pool's tokens, integrated with the function's live
# alias or, where the route names it, its previous alias (previous.tf):
# POST /previous/graphql reaches the deploy before the current one
# (decision 0030). A route is matched on its method and its full path
# before anything else (API Gateway developer guide, "Create routes for
# HTTP APIs", read 2026-10-22). The $default stage, auto-deployed, throttled, with an access log
# that shows what the authorizer refused, which the functions never see.
# No custom domain: the environment's hostname is CloudFront's, which sends
# /graphql here (decision 0018, Issue-39).

data "aws_region" "current" {}

resource "aws_apigatewayv2_api" "this" {
  name          = "${var.name_prefix}-api"
  description   = "The ${var.name_prefix} HTTP API: the hub behind CloudFront."
  protocol_type = "HTTP"
}

# The authorizer checks the signature against the pool's keys, the issuer,
# the expiry, and that the token's aud (an ID token) or client_id (an access
# token) is one of the audience entries (API Gateway developer guide, "Control
# access to HTTP APIs with JWT authorizers", read 2026-10-17). The audiences:
# the stack's own browser client (sign_in.tf), whose tokens a player's
# browser carries, and, where the base has one, its ci client, whose tokens
# the stack test carries; prod has no ci client and one audience (Issue-41).
# The claims reach the function in requestContext.authorizer.jwt.claims.
resource "aws_apigatewayv2_authorizer" "jwt" {
  api_id           = aws_apigatewayv2_api.this.id
  name             = "cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]

  jwt_configuration {
    issuer   = "https://cognito-idp.${data.aws_region.current.region}.amazonaws.com/${var.user_pool_id}"
    audience = compact([var.app_client_id, aws_cognito_user_pool_client.browser.id])
  }
}

resource "aws_apigatewayv2_integration" "function" {
  for_each = local.routed_functions

  api_id                 = aws_apigatewayv2_api.this.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.live[each.key].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_integration" "previous" {
  for_each = local.routed_functions

  api_id                 = aws_apigatewayv2_api.this.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.previous[each.key].invoke_arn
  payload_format_version = "2.0"
}

# One route per manifest entry, flattened to a map keyed "METHOD /path". A
# function with no routes, the migrate function (decision 0068), has no
# integration and no permission for the API to invoke it: only the pipeline
# does, under the apply role.
locals {
  routed_functions = { for name, fn in local.functions : name => fn if length(fn.http) > 0 }

  routes = merge([
    for name, fn in local.routed_functions : {
      for route in fn.http : "${route.method} ${route.path}" => { function = name, alias = route.alias }
    }
  ]...)
}

resource "aws_apigatewayv2_route" "this" {
  for_each = local.routes

  api_id             = aws_apigatewayv2_api.this.id
  route_key          = each.key
  target             = "integrations/${each.value.alias == "previous" ? aws_apigatewayv2_integration.previous[each.value.function].id : aws_apigatewayv2_integration.function[each.value.function].id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.jwt.id
}

resource "aws_lambda_permission" "api" {
  for_each = local.routed_functions

  statement_id  = "AllowThisApi"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function[each.key].function_name
  qualifier     = aws_lambda_alias.live[each.key].name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*/*"
}

resource "aws_lambda_permission" "previous" {
  for_each = local.routed_functions

  statement_id  = "AllowThisApi"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.function[each.key].function_name
  qualifier     = aws_lambda_alias.previous[each.key].name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*/*"
}

resource "aws_cloudwatch_log_group" "api_access" {
  name              = "/aws/apigateway/${var.name_prefix}-api"
  retention_in_days = var.log_retention_days
}

# Served from the base of the API's URL, so the /graphql behavior in
# CloudFront needs no origin path (decision 0018, facts checked).
resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.this.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = var.throttling_rate_limit
    throttling_burst_limit = var.throttling_burst_limit
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.api_access.arn
    format = jsonencode({
      requestId        = "$context.requestId"
      time             = "$context.requestTime"
      method           = "$context.httpMethod"
      routeKey         = "$context.routeKey"
      status           = "$context.status"
      responseLength   = "$context.responseLength"
      latencyMs        = "$context.responseLatency"
      ip               = "$context.identity.sourceIp"
      authorizerError  = "$context.authorizer.error"
      integrationError = "$context.integrationErrorMessage"
    })
  }
}

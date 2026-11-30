using System.Net;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using RtCareFlow.App.Data;

namespace RtCareFlow.App;

/// <summary>Forwarded headers (TLS proxy), security headers and the readiness check.</summary>
public static class HostingHardening
{
    /// <summary>
    /// Built-in demo credentials (<c>demo-ct-key</c>, <c>demo-aria-key</c>, <c>rtcareflow/rtcareflow</c>) are only honoured in
    /// Development, in the test host, or with <c>Security:AllowDemoDefaults=true</c> (the demo compose files set it).
    /// Anywhere else (Production) the intake API answers 401 until real keys are configured.
    /// </summary>
    public static bool AllowDemoDefaults(IHostEnvironment env, IConfiguration config) =>
        env.IsDevelopment() || env.IsEnvironment("Testing") || config.GetValue("Security:AllowDemoDefaults", false);

    /// <summary>
    /// Trusts X-Forwarded-Proto/-For only from loopback, the Docker bridge range (172.16.0.0/12) and what
    /// <c>ForwardedHeaders:KnownProxies</c> (IPs) and <c>ForwardedHeaders:KnownNetworks</c> (CIDRs) add, e.g.
    /// <c>ForwardedHeaders__KnownProxies__0=10.1.2.3</c>. Without a forwarded header (IIS in-process, direct access)
    /// nothing changes: the real scheme is used.
    /// </summary>
    public static IServiceCollection AddRtCareFlowForwardedHeaders(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedFor;
            o.KnownProxies.Clear();
            o.KnownIPNetworks.Clear();
            o.KnownProxies.Add(IPAddress.Loopback);
            o.KnownProxies.Add(IPAddress.IPv6Loopback);
            o.KnownIPNetworks.Add(new System.Net.IPNetwork(IPAddress.Parse("172.16.0.0"), 12));
            foreach (var ip in config.GetSection("ForwardedHeaders:KnownProxies").Get<string[]>() ?? [])
                if (IPAddress.TryParse(ip, out var addr)) o.KnownProxies.Add(addr);
            foreach (var cidr in config.GetSection("ForwardedHeaders:KnownNetworks").Get<string[]>() ?? [])
            {
                var parts = cidr.Split('/');
                if (parts.Length == 2 && IPAddress.TryParse(parts[0], out var net) && int.TryParse(parts[1], out var bits))
                    o.KnownIPNetworks.Add(new System.Net.IPNetwork(net, bits));
            }
        });
        return services;
    }

    /// <summary>
    /// nosniff, no framing, strict referrer. No Content-Security-Policy: the SPA and the AI widget sandbox (srcdoc
    /// iframe) would need a verified policy; see docs/NASAZENI.md.
    /// </summary>
    public static IApplicationBuilder UseSecurityHeaders(this IApplicationBuilder app) => app.Use((ctx, next) =>
    {
        ctx.Response.OnStarting(() =>
        {
            var h = ctx.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["X-Frame-Options"] = "DENY";
            h["Referrer-Policy"] = "strict-origin-when-cross-origin";
            return Task.CompletedTask;
        });
        return next();
    });
}

/// <summary>Readiness: the app can open its database.</summary>
public sealed class DatabaseHealthCheck(AppDbContext db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct)
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Unhealthy("Database not reachable");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return HealthCheckResult.Unhealthy("Database not reachable");   // no exception text: it may carry names
        }
    }
}

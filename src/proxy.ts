import { publicAppUrl } from "@/lib/public-app-url";
import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";

function roleHome(role: string) {
  if (role === "MERCHANT") return "/dashboard/merchant";
  if (role === "MANAGER") return "/dashboard/all-orders";
  if (role === "NOTE_AGENT") return "/dashboard/orders";
  if (role === "PACKAGING_AGENT") return "/dashboard/ready-to-ship";
  if (role === "CLEANING_STAFF") return "/dashboard/finance/my-salary";
  if (role === "CONTENT_EDITOR") return "/dashboard/attendance";
  return "/dashboard";
}

function isAllowed(pathname: string, role: string, userId: string) {
  if (role === "CLEANING_STAFF" && pathname === "/dashboard/attendance") return false;
  if (pathname === "/dashboard/leave" || pathname.startsWith("/dashboard/leave/")) {
    return ["ADMIN", "MANAGER", "AGENT", "NOTE_AGENT", "PACKAGING_AGENT", "CLEANING_STAFF", "CONTENT_EDITOR"].includes(role);
  }

  // Attendance is personal self-service, not the Admin attendance report.
  // These roles have Attendance in their menu (or need it for daily work).
  if (
    (role === "MANAGER" ||
      role === "NOTE_AGENT" ||
      role === "PACKAGING_AGENT" ||
      role === "CLEANING_STAFF" ||
      role === "CONTENT_EDITOR") &&
    pathname === "/dashboard/attendance"
  ) {
    return true;
  }

  // My Salary redirects to /dashboard/finance/salary/[userId].
  // Only permit the employee's own detail page, never another staff member's
  // salary or the Admin Salary Management list.
  if (
    (role === "MANAGER" ||
      role === "NOTE_AGENT" ||
      role === "PACKAGING_AGENT" ||
      role === "CLEANING_STAFF" ||
      role === "CONTENT_EDITOR") &&
    (pathname === "/dashboard/finance/my-salary" ||
      (Boolean(userId) &&
        pathname === `/dashboard/finance/salary/${userId}`))
  ) {
    return true;
  }

  if (role === "MERCHANT") {
    return (
      pathname === "/dashboard/merchant" ||
      pathname.startsWith("/dashboard/merchant/")
    );
  }

  if (role === "CLEANING_STAFF" || role === "CONTENT_EDITOR") {
    return (
      pathname === "/dashboard/attendance" ||
      pathname === "/dashboard/finance/my-salary" ||
      (Boolean(userId) &&
        pathname === `/dashboard/finance/salary/${userId}`)
    );
  }

  if (role === "MANAGER") {
    return (
      pathname === "/dashboard/attendance/report" ||
      pathname.startsWith("/dashboard/attendance/report/") ||
      pathname === "/dashboard/all-orders" ||
      pathname.startsWith("/dashboard/all-orders/") ||
      pathname === "/dashboard/exchange" ||
      pathname.startsWith("/dashboard/exchange/") ||
      pathname === "/dashboard/ready-to-ship" ||
      pathname.startsWith("/dashboard/ready-to-ship/") ||
      pathname === "/dashboard/post-print-actions" ||
      pathname.startsWith("/dashboard/post-print-actions/") ||
      pathname === "/dashboard/ready-date-shift" ||
      pathname.startsWith("/dashboard/ready-date-shift/") ||
      pathname === "/dashboard/stock-out" ||
      pathname.startsWith("/dashboard/stock-out/") ||
      pathname === "/dashboard/damage-products" ||
      pathname.startsWith("/dashboard/damage-products/") ||
      pathname === "/dashboard/products" ||
      pathname.startsWith("/dashboard/products/") ||
      pathname === "/dashboard/stock-adjustments" ||
      pathname.startsWith("/dashboard/stock-adjustments/") ||
      pathname === "/dashboard/pathao-return-track" ||
      pathname.startsWith("/dashboard/pathao-return-track/") ||
      pathname === "/dashboard/pathao-past-return-history" ||
      pathname.startsWith("/dashboard/pathao-past-return-history/") ||
      pathname === "/dashboard/pathao-daily-report" ||
      pathname.startsWith("/dashboard/pathao-daily-report/") ||
      pathname === "/dashboard/pathao-delivery-report" ||
      pathname.startsWith("/dashboard/pathao-delivery-report/") ||
      pathname === "/dashboard/products-purchases/local-purchase" ||
      pathname.startsWith("/dashboard/products-purchases/local-purchase/") ||
      pathname === "/dashboard/products-purchases/purchase-orders" ||
      pathname.startsWith("/dashboard/products-purchases/purchase-orders/") ||
      pathname === "/dashboard/products-purchases/received-orders" ||
      pathname.startsWith("/dashboard/products-purchases/received-orders/") ||
      pathname === "/dashboard/finance/office-daily-costing" ||
      pathname.startsWith("/dashboard/finance/office-daily-costing/")
    );
  }

  if (pathname === "/dashboard/unified-inbox" || pathname.startsWith("/dashboard/unified-inbox/")) return ["ADMIN", "AGENT", "NOTE_AGENT"].includes(role);
  if (pathname === "/dashboard/shop-settings/social-connections" || pathname.startsWith("/dashboard/shop-settings/social-connections/")) return role === "ADMIN";

  if (role === "NOTE_AGENT") {
    return (
      pathname === "/dashboard/orders" ||
      pathname === "/dashboard/all-orders" ||
      pathname.startsWith("/dashboard/all-orders/") ||
      pathname === "/dashboard/exchange" ||
      pathname.startsWith("/dashboard/exchange/") ||
      pathname === "/dashboard/pathao-problem" ||
      pathname.startsWith("/dashboard/pathao-problem/")
    );
  }

  if (role === "PACKAGING_AGENT") {
    return (
      pathname === "/dashboard/exchange" ||
      pathname.startsWith("/dashboard/exchange/") ||
      pathname === "/dashboard/ready-to-ship" ||
      pathname.startsWith("/dashboard/ready-to-ship/") ||
      pathname === "/dashboard/post-print-actions" ||
      pathname === "/dashboard/pathao-orders" ||
      pathname.startsWith("/dashboard/pathao-orders/") ||
      pathname === "/dashboard/pathao-return-track" ||
      pathname.startsWith("/dashboard/pathao-return-track/") ||
      pathname === "/dashboard/pathao-past-return-history" ||
      pathname.startsWith("/dashboard/pathao-past-return-history/") ||
      pathname === "/dashboard/pathao-daily-report" ||
      pathname.startsWith("/dashboard/pathao-daily-report/") ||
      pathname === "/dashboard/stock-out-import" ||
      pathname.startsWith("/dashboard/stock-out-import/")
    );
  }

  return true;
}

export async function proxy(request: NextRequest) {
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith("/api/")) {
    if (token?.role === "CONTENT_EDITOR" &&
        pathname !== "/api/attendance/today" &&
        pathname !== "/api/attendance/action" &&
        !pathname.startsWith("/api/auth/")) {
      return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
    }
    return NextResponse.next();
  }

  if (!token) {
    return NextResponse.redirect(publicAppUrl("/login", request.nextUrl.origin));
  }

  const role = String(token.role || "");
  const userId = String(token.id || "");

  if (
    pathname === "/dashboard" &&
    (role === "MERCHANT" ||
      role === "MANAGER" ||
      role === "NOTE_AGENT" ||
      role === "PACKAGING_AGENT" ||
      role === "CLEANING_STAFF")
  ) {
    return NextResponse.redirect(publicAppUrl(roleHome(role), request.nextUrl.origin));
  }

  if (!isAllowed(pathname, role, userId)) {
    return NextResponse.redirect(publicAppUrl(roleHome(role), request.nextUrl.origin));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/api/:path*"],
};

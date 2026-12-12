import assert from "node:assert/strict";
import { test } from "node:test";
import { publicAppOrigin, publicAppUrl } from "./public-app-url";
const origin="https://oms-production-f0a9.up.railway.app";
const internal="https://0.0.0.0:8080";
test("OAuth callbacks return to the configured public host",()=>{
  const env={NODE_ENV:"production",NEXTAUTH_URL:origin};
  assert.equal(publicAppUrl("/dashboard/shop-settings?hrEmail=connected",internal,env).href,origin+"/dashboard/shop-settings?hrEmail=connected");
  assert.equal(publicAppUrl("/dashboard/ads-cost/sync?connected=1",internal,env).href,origin+"/dashboard/ads-cost/sync?connected=1");
});
test("Railway domain and production fallback ignore internal and untrusted origins",()=>{
  assert.equal(publicAppOrigin(internal,{NODE_ENV:"production",NEXTAUTH_URL:internal,RAILWAY_PUBLIC_DOMAIN:"example.up.railway.app"}),"https://example.up.railway.app");
  assert.equal(publicAppOrigin("https://untrusted.example",{NODE_ENV:"production"}),origin);
  assert.equal(publicAppOrigin("http://localhost:3000",{NODE_ENV:"development"}),"http://localhost:3000");
});
test("redirect paths cannot escape configured host",()=>{
  assert.throws(()=>publicAppUrl("//untrusted.example",internal,{NODE_ENV:"production"}));
  assert.throws(()=>publicAppUrl("/\\untrusted.example",internal,{NODE_ENV:"production"}));
});

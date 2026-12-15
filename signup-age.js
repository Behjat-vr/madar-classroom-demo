"use strict";
function schoolBirthMonth() {
  const date = new Intl.DateTimeFormat("en-US-u-ca-persian", {
    timeZone:"Asia/Tehran", year:"numeric", month:"numeric"
  }).formatToParts(new Date());
  const part = type => Number(date.find(p => p.type === type).value);
  return part("year") * 12 + part("month") - 1;
}
if (typeof module !== "undefined") module.exports = schoolBirthMonth;

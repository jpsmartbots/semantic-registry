# SOP-DIG-001 — Digital Engagement Standard

| | |
|---|---|
| **Owner** | Digital Banking (Director, Digital Channels) |
| **Data steward** | Enterprise Data Office |
| **Effective** | 2026-03-01 |
| **Revision** | 2 |
| **Applies to** | Digital adoption reporting, channel strategy |

## 1. Purpose

Defines who counts as a digital user, so that adoption figures from the digital
banking vendor and from the data warehouse agree.

## 2. Definitions

**Digital login.** One row per member, per day, per platform on which the member
authenticated to online or mobile banking (`digital_logins`).

**Digital platform.** Where the login happened:

| Code | Platform | Channel |
|---|---|---|
| `IOS` | iPhone app | Mobile |
| `AND` | Android app | Mobile |
| `WEB` | Online banking in a browser | Web |

**Digitally active member.** An active member (SOP-MBR-001) with at least one
digital login in the last 30 days, on any platform.

**Mobile active member.** A digitally active member with at least one login on
`IOS` or `AND` in the last 30 days.

## 3. Rules

1. Enrolment is not engagement. A member who enrolled and never logs in is not
   digitally active.
2. Digital adoption rate is digitally active members divided by active members.
3. Count members, not logins or sessions.

## 4. Review

Reviewed annually by Digital Banking.

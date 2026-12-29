// The address emailed sign-in and password-reset links use. Same page as
// /auth/confirm, on a path the iOS app does not claim as a universal link (see
// public/.well-known/apple-app-site-association), so the link always opens in
// the browser. The app claimed /auth/*, and when it opened without receiving
// the link the member just saw the login page. Keep this path out of that
// file. /auth/confirm stays for emails sent before this change.
export { default } from '../auth/confirm/page';

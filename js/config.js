/* Optional: add a TURN relay so calls also connect on strict mobile networks and firewalls.
   Without it, calls use free STUN servers, which work on most home and Wi-Fi connections.
   Example (credentials come from your TURN provider, e.g. a self-hosted coturn server):
   window.NH_TURN = [{ urls: 'turn:turn.example.org:3478', username: 'USER', credential: 'PASSWORD' }];
*/
window.NH_TURN = [];
// TURN relay credentials endpoint (server-side function; holds the secret). Leave as is once deployed.
window.NH_TURN_URL = 'https://jpnddovbivuihfkbsuiu.supabase.co/functions/v1/turn-credentials';
// Document library: short-lived upload and view links (server-side function).
window.NH_RES_URL = 'https://jpnddovbivuihfkbsuiu.supabase.co/functions/v1/resources';
// Call alerts: public key (safe to share) and the sending function.
window.NH_PUSH_KEY = 'BBFMeKS_iHHynnOlhTOlCwuTvUuJi5eZbjIu6OiHWvY6mi-lAkxiRpEy3zzvEQknGZrrtaKa1u-i1Z73nggCeCk';
window.NH_PUSH_URL = 'https://jpnddovbivuihfkbsuiu.supabase.co/functions/v1/call-push';
// Notices: save and push a message to a chosen audience (server-side function).
window.NH_SEND_URL = 'https://jpnddovbivuihfkbsuiu.supabase.co/functions/v1/send-notice';

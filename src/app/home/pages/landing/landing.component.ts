import { ChangeDetectionStrategy, Component } from '@angular/core';

// Hardcoded social links (kept in the frontend by decision; admin-configurable later if needed).
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb8utew9xVJlpGneTR2j';
export const TIKTOK_PROFILE_URL = 'https://www.tiktok.com/@lessencedecerise';
export const INSTAGRAM_PROFILE_URL = 'https://www.instagram.com/lessencedecerise';

@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LandingComponent {
  readonly whatsappChannelUrl = WHATSAPP_CHANNEL_URL;
  readonly tiktokUrl = TIKTOK_PROFILE_URL;
  readonly instagramUrl = INSTAGRAM_PROFILE_URL;
}

import { ChangeDetectionStrategy, Component } from '@angular/core';

// Hardcoded for now: replace with the real links when available.
export const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/PENDIENTE';
export const TIKTOK_PROFILE_URL = 'https://www.tiktok.com/@PENDIENTE';

@Component({
  selector: 'app-landing',
  templateUrl: './landing.component.html',
  styleUrls: ['./landing.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LandingComponent {
  readonly whatsappChannelUrl = WHATSAPP_CHANNEL_URL;
  readonly tiktokUrl = TIKTOK_PROFILE_URL;
}

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { LandingComponent } from './landing.component';

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [LandingComponent],
      imports: [RouterTestingModule]
    }).compileComponents();

    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
  });

  it('muestra la marca, el tagline y la ubicación', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain("L'Essence de Cerise");
    expect(text).toContain('Descubre nuestra colección exclusiva');
    expect(text).toContain('Somos una tienda online ubicada en Maracaibo ❤️');
  });

  it('muestra los 4 accesos: canal de WhatsApp, TikTok, Instagram y catálogo', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    expect(links.length).toBe(4);
    expect(links.map(link => link.textContent?.trim())).toEqual(['Canal de WhatsApp', 'TikTok', 'Instagram', 'Catálogo']);
  });

  it('abre los canales sociales en una pestaña nueva con los links reales', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const [whatsapp, tiktok, instagram] = links;
    expect(whatsapp.getAttribute('href')).toBe('https://whatsapp.com/channel/0029Vb8utew9xVJlpGneTR2j');
    expect(tiktok.getAttribute('href')).toBe('https://www.tiktok.com/@lessencedecerise');
    expect(instagram.getAttribute('href')).toBe('https://www.instagram.com/lessencedecerise');
    for (const link of [whatsapp, tiktok, instagram]) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('el botón Catálogo navega a /catalog', () => {
    const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('a.landing__button'));
    const catalog = links[3];
    expect(catalog.getAttribute('href')).toBe('/catalog');
  });
});

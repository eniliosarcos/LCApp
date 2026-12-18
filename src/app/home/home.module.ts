import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SharedModule } from '../shared/shared.module';
import { HomeRoutingModule } from './home-routing.module';
import { HomeComponent } from './pages/home/home.component';
import { LandingComponent } from './pages/landing/landing.component';

@NgModule({
  declarations: [HomeComponent, LandingComponent],
  imports: [CommonModule, FormsModule, SharedModule, HomeRoutingModule]
})
export class HomeModule {}

import { Module } from '@nestjs/common';
import { PrivacyController } from './privacy.controller.js';
import { PrivacyService } from './privacy.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';
import { SkillsController } from './skills.controller.js';
import { SkillsService } from './skills.service.js';

/** The rescuer's own profile (H5-perfil), their courses and skills (H5-habilidades) and «Mis datos y privacidad» (H6-privacidad). The cipher comes from the global `SensitiveModule`, the `FileStorage` from `FilesModule`. */
@Module({ controllers: [ProfileController, SkillsController, PrivacyController], providers: [ProfileService, SkillsService, PrivacyService] })
export class ProfileModule {}

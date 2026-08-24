import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Le mot de passe actuel est requis.' })
  currentPassword!: string;

  @IsString({ message: 'Le nouveau mot de passe est requis.' })
  @MinLength(4, {
    message: 'Le nouveau mot de passe doit contenir au moins 4 caractères.',
  })
  newPassword!: string;
}

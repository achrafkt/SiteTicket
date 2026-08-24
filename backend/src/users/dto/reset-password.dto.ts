import { IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @IsString({ message: 'Le mot de passe est requis.' })
  @MinLength(4, {
    message: 'Le mot de passe doit contenir au moins 4 caractères.',
  })
  password!: string;
}

import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'Veuillez saisir une adresse e-mail valide.' })
  email!: string;

  @IsString({ message: 'Le mot de passe est requis.' })
  @IsNotEmpty({ message: 'Le mot de passe est requis.' })
  @MinLength(4, {
    message: 'Le mot de passe doit contenir au moins 4 caractères.',
  })
  password!: string;
}
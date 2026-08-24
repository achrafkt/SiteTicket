import { IsBoolean, IsEmail, IsOptional, IsString, IsUUID } from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsUUID('4', { message: 'Le rôle sélectionné est invalide.' })
  roleId?: string;

  @IsOptional()
  @IsString({ message: 'Le prénom doit être une chaîne de caractères.' })
  firstName?: string;

  @IsOptional()
  @IsString({ message: 'Le nom doit être une chaîne de caractères.' })
  lastName?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Veuillez saisir une adresse e-mail valide.' })
  email?: string;

  @IsOptional()
  @IsString({ message: 'Le téléphone doit être une chaîne de caractères.' })
  phone?: string;

  @IsOptional()
  @IsBoolean({ message: 'Le statut actif doit être un booléen.' })
  isActive?: boolean;
}
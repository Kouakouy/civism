# ADR 0001 : monorepo et monolithe modulaire
Date : 2026-12-31
- Contexte : trois applications, une petite équipe.
- Décision : un seul dépôt ; API NestJS en monolithe modulaire.
- Alternatives : dépôts séparés, microservices.
- Conséquences : contrat d'API et CI au même endroit ; extraction possible plus tard.

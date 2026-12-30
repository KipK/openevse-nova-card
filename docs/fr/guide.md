[English](../en/guide.md)

# La carte OpenEVSE Nova

Cette carte affiche votre borne sur un tableau de bord Home Assistant, et la pilote si vous l’avez autorisé dans Nova.

<img src="../images/card-fr.png" alt="La carte : charge en cours à 2,5 kW, batterie à 64 % pour une limite de 80 %, réglage du courant, mode et boutons" width="360">

## Avant de commencer

- Home Assistant 2026.11 ou plus récent. HACS y est intégré sous le nom de **Marketplace**.
- Votre borne est déjà dans Home Assistant : dans Nova, **Réglages** > **MQTT**, l’option **Home Assistant** est cochée ([aide](https://github.com/KipK/openevse-nova/blob/main/docs/fr/home-assistant.md)).
- Pour piloter la borne, cochez aussi **Accepter les commandes**. Sinon la carte affiche seulement.

## Installer

Avec un compte administrateur :

1. Ouvrez **Paramètres** > **Marketplace** > **Ajouter grâce à un lien**.
2. Collez `https://github.com/KipK/openevse-nova-card` et ajoutez-le. Home Assistant demande de vous connecter à GitHub si ce n’est pas déjà fait.
3. Ouvrez **OpenEVSE Nova Card** et choisissez **Installer**.
4. Rechargez la page de votre navigateur.

## Ajouter la carte

1. Ouvrez votre tableau de bord et choisissez **Modifier le tableau de bord**.
2. Choisissez **Ajouter une carte**, puis cherchez **OpenEVSE Nova**.
3. Choisissez votre borne et enregistrez. Il n’y a rien d’autre à régler : la carte trouve le reste.

Pour deux bornes, ajoutez deux cartes.

## Lire la carte

- **La couleur** : vert, la voiture charge ; bleu, la charge attend ou est en pause ; orange, quelque chose limite ou bloque la charge ; rouge, un problème. La grande icône en fond rappelle l’état : prise barrée si la voiture est débranchée, soleil en charge solaire, horloge si la charge attend.
- **Le remplissage** montre la batterie de la voiture si Nova la connaît, sinon l’avancement de la limite de charge. Le trait pointillé est la limite de batterie que vous avez choisie.
- **Limite choisie** est votre réglage. **Autorisé** est ce que Nova permet en ce moment, s’il permet moins. Sous la puissance en kW, le chiffre en **A** est ce que la voiture prend vraiment. Exemple : vous avez choisi 16 A, mais le délestage n’en autorise que 9.
- **•••** ouvre les détails : voiture, maison, solaire, programmation.
- **Branché** ou **Débranché**, à côté du nom, dit si la voiture est branchée, quel que soit le mode.

Après une commande, la carte affiche « demandée » jusqu’à ce que la borne confirme. Si la borne refuse, la carte dit pourquoi. Elle ne renvoie jamais une commande toute seule.

## Mettre une limite

Touchez **Limites**. Les deux sortes peuvent servir en même temps :

- **Arrêter la charge** à une énergie, une durée, un niveau de batterie ou une autonomie. Exemple : s’arrêter à 80 %.
- **Réduire le courant** pendant un moment. Exemple : 8 A pendant 2 heures, le temps du repas. Ensuite, votre limite choisie revient.

La case montre ce qui est en place : « 80 % · 8 A » veut dire arrêt à 80 % et courant réduit à 8 A.

## Problèmes courants

**La carte n’apparaît pas dans la liste, ou affiche une erreur.** Rechargez la page. Dans l’application mobile, fermez-la complètement puis rouvrez-la.

**Ma borne n’est pas proposée.** Vérifiez qu’elle apparaît dans **Paramètres** > **Appareils et services** > **MQTT**. Sinon, cochez **Home Assistant** dans Nova.

**Il n’y a aucun bouton.** Cochez **Accepter les commandes** dans Nova. La carte s’adapte d’elle-même.

**« Borne hors ligne ».** Home Assistant ne reçoit plus rien de la borne : vérifiez son alimentation, le Wi-Fi et le broker MQTT.

**La batterie ou l’autonomie manque.** Nova doit d’abord les recevoir : voyez [les données du véhicule](https://github.com/KipK/openevse-nova/blob/main/docs/fr/vehicle.md). Sans elles, les limites correspondantes ne sont pas proposées.

**« Présentez votre badge pour charger ».** Votre borne demande un badge : présentez-le devant elle.

**Je veux démarrer sans badge depuis la carte.** Dans Nova, autorisez le [démarrage sans badge](https://github.com/KipK/openevse-nova/blob/main/docs/fr/badges.md#démarrer-sans-badge). Voiture branchée, la carte affiche alors **Démarrer sans badge**. Il faut une version de Nova qui transmet cette autorisation : sinon, mettez la borne à jour.

**« Le lecteur de badge ne répond pas ».** Aucune nouvelle charge ne peut démarrer, même sans badge : voyez [l’aide de Nova](https://github.com/KipK/openevse-nova/blob/main/docs/fr/badges.md).

**Boost n’est pas proposé.** Il n’existe qu’en mode Solaire ou Programmé, et pas tant que la borne attend un badge.

**Je ne peux pas modifier les plages horaires.** Elles se règlent dans Nova.

Autre chose ? [Signalez-le ici](https://github.com/KipK/openevse-nova-card/issues), avec la version de Home Assistant et celle de la carte.

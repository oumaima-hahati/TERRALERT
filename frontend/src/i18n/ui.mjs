import {alertText} from './alert-language.mjs';
let language='en';
export function setUiLanguage(value){language=value==='fr'?'fr':'en';}
export const uiLanguage=()=>language;
export function initialLanguage(){try{return localStorage.getItem('terralert-language')==='fr'?'fr':'en'}catch{return 'en'}}
const dictionary=Object.fromEntries(`
Flooding|Inondations
Forest fire weather|Météo des incendies de forêt
Heatwaves|Vagues de chaleur
Cold waves|Vagues de froid
Forecast unavailable|Prévision indisponible
Possible heatwave|Vague de chaleur possible
Possible cold wave|Vague de froid possible
Unusually warm days|Jours exceptionnellement chauds
Unusually cold days|Jours exceptionnellement froids
No unusual temperatures expected|Aucune température inhabituelle prévue
High fire danger screening|Évaluation de danger élevé d’incendie
High or higher fire danger|Danger d’incendie élevé ou supérieur
Fire danger below High|Danger d’incendie inférieur au niveau élevé
Rainfall below flood screening level|Précipitations sous le seuil d’évaluation des crues
No rainfall trigger|Aucun déclenchement par les précipitations
Light rainfall|Précipitations faibles
Increased monitoring|Surveillance renforcée
Heavy rain below model threshold|Fortes précipitations sous le seuil du modèle
Partial day|Journée partielle
Message preview|Aperçu du message
Tangier|Tanger
11 monitored communes|11 communes surveillées
Tangier — 11 monitored communes|Tanger — 11 communes surveillées
Climate averages and trends|Moyennes et tendances climatiques
Historical weather|Historique météorologique
Commune comparisons|Comparaison des communes
Weather anomalies|Anomalies météorologiques
Past hazard indicators|Indicateurs historiques des risques
Climate averages|Moyennes climatiques
Weather trends|Tendances météorologiques
Commune statistics|Statistiques communales
Fire archive|Archives des incendies
Explore average weather conditions from 2001 to 2025 and compare them with past weather trends.|Explorez les conditions météorologiques moyennes de 2001 à 2025 et comparez-les aux tendances historiques.
Explore daily observations and how rainfall and temperature are distributed.|Explorez les observations quotidiennes et la distribution des précipitations et des températures.
Rank monitored communes or align observed time series for a shared period.|Classez les communes surveillées ou comparez leurs séries temporelles sur une période commune.
Explore unusual combinations of weather readings detected by the Isolation Forest model, and how often they occur.|Explorez les combinaisons météorologiques inhabituelles détectées par le modèle Isolation Forest et leur fréquence.
Explore flood-related terrain, historical fire weather and detections, and observed heat and cold indicators.|Explorez les terrains liés aux inondations, les conditions historiques d’incendie et les indicateurs de chaleur et de froid.
Check automated monitoring updates, the approved model and its historical evaluation.|Consultez les mises à jour automatiques, le modèle approuvé et son évaluation historique.
Indicator rankings|Classement des indicateurs
Compare weather time series|Comparer les séries météorologiques
Hazard indicators|Indicateurs de risques
Compare with|Comparer avec
Measure|Mesure
Interval|Intervalle
Daily|Quotidien
Monthly|Mensuel
Seasonal|Saisonnier
Annual|Annuel
Minimum temperature|Température minimale
Maximum temperature|Température maximale
Vegetation cover|Couverture végétale
Urban land cover|Occupation urbaine du sol
Tree cover|Couverture arborée
Total mapped river length|Longueur totale du réseau hydrographique cartographié
Mean river distance|Distance moyenne aux cours d’eau
Maximum stream order|Ordre maximal des cours d’eau
Heatwave events|Épisodes de vague de chaleur
Heatwave days|Jours de vague de chaleur
Cold-wave events|Épisodes de vague de froid
Cold-wave days|Jours de vague de froid
Cold-wave day share|Proportion de jours de vague de froid
Average historical fire danger index (FWI)|Indice historique moyen de danger d’incendie (FWI)
Highest historical fire danger index (FWI)|Indice historique maximal de danger d’incendie (FWI)
Days with high or higher fire danger|Jours de danger d’incendie élevé ou supérieur
Share of days with high or higher fire danger|Proportion de jours de danger d’incendie élevé ou supérieur
Days with extreme fire danger|Jours de danger d’incendie extrême
Past heat sources detected by satellite|Sources de chaleur historiques détectées par satellite
Weather anomaly score|Score d’anomalie météorologique
Days flagged as unusual|Jours signalés comme inhabituels
Forest and vegetation fires|Incendies de forêt et de végétation
Average upstream water collection area (MFD)|Surface contributive amont moyenne (MFD)
Median upstream water collection area (MFD)|Surface contributive amont médiane (MFD)
95th percentile of upstream water collection area (MFD)|95e percentile de la surface contributive amont (MFD)
99th percentile of upstream water collection area (MFD)|99e percentile de la surface contributive amont (MFD)
Largest upstream water collection area (MFD)|Surface contributive amont maximale (MFD)
Upstream area data coverage (MFD)|Couverture des données de surface contributive (MFD)
Explore how rivers and terrain influence flooding. See Forecasts for experimental flood assessments.|Explorez l’influence du réseau hydrographique et du relief sur les inondations. Consultez les prévisions pour les évaluations expérimentales.
Historical FWI describes the weather’s potential for vegetation fires. Satellite detections are thermal observations, and may have other causes.|Le FWI historique décrit les conditions météorologiques favorables aux feux de végétation. Les détections satellitaires sont des observations thermiques qui peuvent avoir d’autres causes.
Historical heatwave events and days use the published temperature and duration rules. Potential exposure uses the reference population.|Les épisodes et jours historiques de vague de chaleur utilisent les critères publiés de température et de durée. L’exposition potentielle utilise la population de référence.
Historical cold-wave events, days and day share use the published temperature and duration rules.|Les épisodes, jours et proportions historiques de vague de froid utilisent les critères publiés de température et de durée.
Average weather for 2001–2025. The selected dates apply only to the rainfall trends below.|Météo moyenne de 2001 à 2025. Les dates choisies s’appliquent uniquement aux tendances de précipitations ci-dessous.
Choose an ordered period of up to 30 years.|Choisissez une période chronologique de 30 ans maximum.
Rainfall over time|Évolution des précipitations
Weather distributions|Distributions météorologiques
How often weather anomalies occur across communes|Fréquence des anomalies météorologiques par commune
Heatmap series|Série de la carte thermique
Export chart data|Exporter les données du graphique
Analytics workspaces|Espaces d’analyse
Analytics filters|Filtres d’analyse
Chart selection|Sélection du graphique
Ask about the current chart, selected communes, or date range.|Posez une question sur le graphique actuel, les communes ou la période sélectionnée.
Approved anomaly results are unavailable.|Les résultats d’anomalies approuvés sont indisponibles.
No records with values for this selection.|Aucun enregistrement disponible pour cette sélection.
Illustrative flood scenario using real terrain. Not a prediction of flood extent or an official warning.|Scénario illustratif d’inondation sur un terrain réel. Ni prévision de l’emprise des eaux ni alerte officielle.
Interactive 3D flood simulation|Simulation interactive 3D d’inondation
Overview|Vue d’ensemble
Explore Map|Carte interactive
Analytics|Analyses
Forecasts|Prévisions
3D Simulation|Simulation 3D
Alerts|Alertes
Skip to content|Aller au contenu
Tangier dashboard navigation|Navigation du tableau de bord de Tanger
Switch to light theme|Activer le thème clair
Switch to dark theme|Activer le thème sombre
Open GeoAI|Ouvrir GeoAI
For emergency warnings, follow official channels.|Pour les alertes d’urgence, suivez les canaux officiels.
Explore past weather, compare communes and understand hazard patterns.|Explorez la météo passée, comparez les communes et comprenez les tendances des risques.
See upcoming weather and possible natural hazards across the 11 communes.|Consultez les prévisions météorologiques et les risques naturels potentiels dans les 11 communes.
Explore flood mechanisms through an interactive 3D environment in Dar Chaoui.|Explorez les mécanismes d’inondation dans un environnement 3D interactif à Dar Chaoui.
Review qualifying hazard forecasts and monitoring status.|Consultez les prévisions de risques répondant aux critères et l’état de la surveillance.
Intelligent environmental monitoring|Surveillance environnementale intelligente
Understand the territory. Anticipate natural hazards.|Comprendre le territoire. Anticiper les risques naturels.
An intelligent monitoring and forecasting platform combining artificial intelligence, geographic information systems and environmental data to assess flood, wildfire, heatwave and cold-wave conditions.|Une plateforme intelligente de surveillance et de prévision combinant intelligence artificielle, systèmes d’information géographique et données environnementales pour évaluer les risques d’inondation, d’incendie de forêt, de vague de chaleur et de vague de froid.
Explore the study area|Explorer la zone d’étude
Monitoring area|Zone surveillée
All monitored communes|Toutes les communes surveillées
Open Explore Map|Ouvrir la carte interactive
Weather outlook|Prévisions météorologiques
Weather summary|Synthèse météorologique
Risk outlook|Perspectives de risques
View details|Voir les détails
Communes to check|Communes à surveiller
Latest monitoring updates|Dernières mises à jour de surveillance
System and model monitoring|Surveillance du système et des modèles
Explore historical trends|Explorer les tendances historiques
View commune map|Voir la carte des communes
Forecasts published|Prévisions publiées
Update failed|Échec de la mise à jour
Update delayed|Mise à jour retardée
Awaiting publication|En attente de publication
Checking update|Vérification de la mise à jour
Status unavailable|État indisponible
Potential heatwave|Vague de chaleur potentielle
Potential cold wave|Vague de froid potentielle
No published research candidates or duration-qualified thermal events in the available window.|Aucun événement de recherche publié ni événement thermique répondant au critère de durée sur la période disponible.
A current research forecast is needed to identify communes for review.|Une prévision de recherche actuelle est nécessaire pour identifier les communes à surveiller.
Notifications|Notifications
Automatic email and Telegram research advisories.|Avis de recherche automatiques par e-mail et Telegram.
Manage|Gérer
Automatic sending|Envoi automatique
Email|E-mail
Ready|Prêt
Setup needed|Configuration requise
Add recipient|Ajouter un destinataire
Telegram is ready. Add a Telegram recipient and connect their account to unlock Simulate alert.|Telegram est prêt. Ajoutez un destinataire et connectez son compte pour pouvoir simuler une alerte.
Email and Telegram sender accounts have not been connected yet.|Les comptes d’envoi e-mail et Telegram ne sont pas encore connectés.
All hazards|Tous les risques
Urgent only|Urgent uniquement
High + urgent|Élevé + urgent
Awaiting Start|En attente de démarrage
Not activated|Non activé
Copy invite|Copier l’invitation
Open bot|Ouvrir le bot
Simulate alert|Simuler une alerte
Edit|Modifier
No recipients yet. Add an authorized email address or Telegram chat.|Aucun destinataire. Ajoutez une adresse e-mail ou un compte Telegram autorisé.
Hazard|Risque
Hazards|Risques
Message language|Langue des messages
Send simulation|Envoyer la simulation
Cancel|Annuler
Channel|Canal
Email address|Adresse e-mail
Telegram username|Nom d’utilisateur Telegram
Label (optional)|Libellé (facultatif)
Notify when|Notifier lorsque
High priority or urgent|Priorité élevée ou urgente
Share the invitation link after saving. The recipient must press Start to authorize and connect their account.|Partagez le lien d’invitation après l’enregistrement. Le destinataire doit appuyer sur Démarrer pour autoriser et connecter son compte.
Recipient agrees to receive research advisories.|Le destinataire accepte de recevoir des avis de recherche.
Save recipient|Enregistrer le destinataire
Messages use fresh qualifying forecasts and are not official emergency warnings. No per-alert approval is needed.|Les messages utilisent des prévisions récentes répondant aux critères. Ce ne sont pas des alertes officielles. Aucune validation individuelle n’est nécessaire.
Connecting…|Connexion…
Paused|En pause
Sender setup required|Configuration de l’expéditeur requise
Some forecasts unavailable|Certaines prévisions sont indisponibles
Monitoring active|Surveillance active
Notification service unavailable.|Service de notification indisponible.
Notification service unavailable|Service de notification indisponible
Request failed|Échec de la requête
Recipient saved. Share the connection link if authorization is pending.|Destinataire enregistré. Partagez le lien de connexion si l’autorisation est en attente.
Recipient saved. Matching advisories will be sent automatically when the channel is ready.|Destinataire enregistré. Les avis correspondants seront envoyés automatiquement lorsque le canal sera prêt.
Send a clearly labeled fictional alert to this authorized recipient?|Envoyer une alerte fictive clairement identifiée à ce destinataire autorisé ?
Simulation accepted by the messaging provider. Check the recipient chat or inbox.|Simulation acceptée par le fournisseur de messagerie. Vérifiez la conversation ou la boîte de réception.
Simulation delivery could not be confirmed.|La livraison de la simulation n’a pas pu être confirmée.
Enable automatic research advisories for authorized recipients?|Activer les avis de recherche automatiques pour les destinataires autorisés ?
Could not copy connection link.|Impossible de copier le lien de connexion.
Remove this notification recipient?|Supprimer ce destinataire ?
Edit recipient|Modifier le destinataire
New recipient|Nouveau destinataire
No real forecast is changed.|Aucune prévision réelle n’est modifiée.
Risk alerts|Alertes de risques
Alert simulation|Simulation d’alerte
No active risk alerts|Aucune alerte de risque active
Monitoring is ongoing.|La surveillance est en cours.
Research assessments, not official warnings.|Évaluations de recherche, pas des alertes officielles.
Some forecast data may be unavailable. Research assessments, not official warnings.|Certaines données de prévision peuvent être indisponibles. Évaluations de recherche, pas des alertes officielles.
View forecast|Voir la prévision
Checking forecasts…|Vérification des prévisions…
Wildfire danger|Danger d’incendie de forêt
Flood risk|Risque d’inondation
Fire-weather conditions may support fire spread if ignition occurs.|Les conditions météorologiques peuvent favoriser la propagation d’un incendie en cas de départ de feu.
Rainfall and the experimental flood model meet elevated screening criteria.|Les précipitations et le modèle expérimental d’inondation répondent aux critères de risque élevé.
Unusually high temperatures meet the consecutive-day criteria.|Les températures exceptionnellement élevées répondent au critère de jours consécutifs.
Unusually low temperatures meet the consecutive-day criteria.|Les températures exceptionnellement basses répondent au critère de jours consécutifs.
Temperature|Température
Wind|Vent
Humidity|Humidité
Rainfall|Précipitations
Current forecast temperature|Température actuelle prévue
Rain in next 24 hours|Pluie dans les prochaines 24 h
Rain in next 72 hours|Pluie dans les prochaines 72 h
24-hour rainfall|Précipitations sur 24 h
Wildfire weather|Météo des incendies
Research forecast|Prévision de recherche
Heatwaves and cold waves|Vagues de chaleur et de froid
Daily forecast comparison|Comparaison des prévisions quotidiennes
Daily measure|Mesure quotidienne
Temperature range|Plage de températures
Rainfall totals|Cumuls de précipitations
Regional fire danger|Danger régional d’incendie
Unusually warm and cold days|Jours exceptionnellement chauds et froids
Hourly outlook|Prévisions horaires
24 hours|24 heures
72 hours|72 heures
Morocco time|Heure du Maroc
Direction|Direction
Regional forecast|Prévisions régionales
Forecast map|Carte des prévisions
Commune forecast|Prévisions par commune
Tangier weather|Météo de Tanger
Inspect a commune|Examiner une commune
Choose a commune|Choisir une commune
Weather by commune|Météo par commune
Commune|Commune
Date|Date
24 h rain|Pluie 24 h
72 h rain|Pluie 72 h
Current-hour forecast|Prévision pour l’heure actuelle
Valid|Valide
Total rainfall|Précipitations totales
Forecast|Prévision
Rainfall forecast unavailable.|Prévision des précipitations indisponible.
Issued alerts|Alertes émises
Preliminary results|Résultats préliminaires
View forecast details|Voir les détails des prévisions
High fire danger forecasts|Prévisions de danger élevé d’incendie
Research only|Recherche uniquement
Highest fire danger index (FWI)|Indice maximal de danger d’incendie (FWI)
Communes assessed|Communes évaluées
Forecast date|Date de prévision
Danger band|Classe de danger
Data update status|État de mise à jour des données
Fire-weather outlook|Prévisions météorologiques des incendies
Fire danger screening results|Résultats d’évaluation du danger d’incendie
Automated forecast updates|Mises à jour automatiques des prévisions
Monitoring reports|Rapports de surveillance
Forecast updates|Mises à jour des prévisions
View system and model monitoring|Voir la surveillance du système et des modèles
Layers|Couches
Active layers|Couches actives
Catalog|Catalogue
No active layers. Open the catalog to add one.|Aucune couche active. Ouvrez le catalogue pour en ajouter une.
Layer opacity|Opacité de la couche
Advanced statistical and observation layers|Couches statistiques et d’observation avancées
Legend|Légende
Commune boundaries|Limites communales
River and stream network|Réseau hydrographique
No detections in this update.|Aucune détection dans cette mise à jour.
Interpolated commune values|Valeurs communales interpolées
Heatmap data unavailable or loading|Données de carte thermique indisponibles ou en cours de chargement
Indicator unavailable|Indicateur indisponible
No values available|Aucune valeur disponible
Commune profile|Profil communal
No indicators were returned for this commune.|Aucun indicateur n’a été retourné pour cette commune.
GeoAI assistant|Assistant GeoAI
Ask what a map layer, weather trend or hazard assessment means for a commune.|Demandez ce que signifie une couche, une tendance météorologique ou une évaluation des risques pour une commune.
Checking…|Vérification…
Map or chart updated|Carte ou graphique mis à jour
Explain current chart|Expliquer le graphique actuel
Flood forecast|Prévision d’inondation
Forecast overlay|Couche de prévision
None|Aucune
Heatwave areas|Zones de vague de chaleur
Cold-wave areas|Zones de vague de froid
High fire danger areas|Zones à danger élevé d’incendie
Hybrid flood model|Modèle hybride d’inondation
Rainfall indicator|Indicateur de précipitations
Experimental screening · not inundation boundaries.|Évaluation expérimentale · pas des limites d’inondation.
From|Du
To|Au
Apply dates|Appliquer les dates
Clear dates|Effacer les dates
Reset filters|Réinitialiser les filtres
Unavailable|Indisponible
Retry|Réessayer
Refresh|Actualiser
Flood forecast unavailable.|Prévision d’inondation indisponible.
Forecast expired. Awaiting a new published run.|Prévision expirée. En attente d’une nouvelle publication.
Area|Zone
Hybrid hazard index (0–1)|Indice hybride de danger (0–1)
Terrain-based flood susceptibility (0–1)|Susceptibilité aux inondations liée au terrain (0–1)
Screening status|État de l’évaluation
Coverage|Couverture
Valid time (Tangier)|Heure de validité (Tanger)
Topographic|Topographique
Satellite|Satellite
Street|Rues
Map style|Style de carte
Show all communes|Afficher toutes les communes
Explore map|Explorer la carte
Population|Population
Population density|Densité de population
Social vulnerability|Vulnérabilité sociale
People and terrain|Population et terrain
Reference|Référence
Terrain elevation model|Modèle numérique de terrain
Terrain steepness (map)|Pente du terrain (carte)
Land-cover types|Types d’occupation du sol
Built-up areas|Zones bâties
Drainage basin boundaries|Limites des bassins versants
Mapped critical facilities|Infrastructures critiques cartographiées
Average altitude|Altitude moyenne
Average terrain steepness|Pente moyenne du terrain
River network density|Densité du réseau hydrographique
Average distance to rivers|Distance moyenne aux cours d’eau
Historical analytics|Analyses historiques
Historical heatwave days|Jours historiques de vague de chaleur
Historical cold-wave days|Jours historiques de vague de froid
Historical mean FWI|FWI moyen historique
Potential heatwave exposure|Exposition potentielle aux vagues de chaleur
Open full commune forecast|Ouvrir les prévisions communales complètes
First available hour|Première heure disponible
Last available hour|Dernière heure disponible
Loading forecast times…|Chargement des heures de prévision…
No forecast times are available.|Aucune heure de prévision disponible.
Retry flood publication|Réessayer la publication d’inondation
Window|Période
Retry boundaries|Réessayer les limites
Flood assessment|Évaluation d’inondation
Data coverage|Couverture des données
Model details|Détails du modèle
Model version|Version du modèle
Flood screening|Évaluation d’inondation
Fire and thermal forecasts|Prévisions d’incendie et thermiques
Compare|Comparer
Economic establishments|Établissements économiques
Forecast impact|Impact prévu
Regional population and vulnerability|Population et vulnérabilité régionales
Economic impact|Impact économique
Potential financial losses|Pertes financières potentielles
Sources and assumptions|Sources et hypothèses
View impact report|Voir le rapport d’impact
No matching communes.|Aucune commune correspondante.
Communes to include|Communes à inclure
Selected communes|Communes sélectionnées
Add a commune|Ajouter une commune
Heatmap|Carte thermique
Log scale|Échelle logarithmique
Reduce chart|Réduire le graphique
Expand chart|Agrandir le graphique
Updating chart…|Mise à jour du graphique…
View exact rankings|Voir les classements exacts
Rank|Rang
Score|Score
Month|Mois
Year|Année
Group by|Regrouper par
Observed climate trends|Tendances climatiques observées
Observed rainfall over time|Précipitations observées au fil du temps
Rainfall interval|Intervalle des précipitations
Annual totals|Cumuls annuels
Monthly totals|Cumuls mensuels
Use as assistant context|Utiliser comme contexte de l’assistant
Anomaly frequency by commune|Fréquence des anomalies par commune
Anomaly frequency over time|Fréquence des anomalies dans le temps
Explore with GeoAI|Explorer avec GeoAI
Use main chart|Utiliser le graphique principal
Ask GeoAI|Demander à GeoAI
Status|État
Automated monitoring|Surveillance automatique
Latest monitoring run|Dernière exécution de surveillance
Next scheduled update|Prochaine mise à jour prévue
Model integrity|Intégrité du modèle
Historical weather coverage|Couverture météorologique historique
Update history|Historique des mises à jour
Continuous model monitoring|Surveillance continue du modèle
Weather anomaly model|Modèle d’anomalies météorologiques
Historical evaluation|Évaluation historique
Period|Période
`.trim().split('\n').map(x=>x.split('|')));
export function t(value){if(language!=='fr'||typeof value!=='string')return value;return dictionary[value]??alertText(value,'fr');}

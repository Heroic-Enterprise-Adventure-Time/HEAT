export interface PossibleTypesResultData {
  possibleTypes: {
    [key: string]: string[]
  }
}
const result: PossibleTypesResultData = {
  "possibleTypes": {
    "BuildFacilityResult": [
      "BuildFacilitySuccess",
      "Conflict",
      "InsufficientResources",
      "MaxLevel",
      "Requires"
    ],
    "CraftRecipeResult": [
      "Conflict",
      "CraftRecipeSuccess",
      "EngineUpdated",
      "HeroAdventuring",
      "HeroDead",
      "HeroNotHere",
      "HeroRetired",
      "InsufficientResources",
      "Requires",
      "WarehouseFull"
    ],
    "DiscardAdventureResult": [
      "AdventureSettled",
      "AdventureVerifiable",
      "Conflict",
      "DiscardAdventureSuccess"
    ],
    "Error": [
      "AdventureDiscarded",
      "AdventureOpen",
      "AdventureSettled",
      "AdventureVerifiable",
      "Conflict",
      "EngineUpdated",
      "HallFull",
      "HallLevel",
      "HeroAdventuring",
      "HeroDead",
      "HeroNotHere",
      "HeroRetired",
      "InsufficientResources",
      "MaxLevel",
      "Requires",
      "WarehouseFull"
    ],
    "JoinGameResult": [
      "JoinGameSuccess"
    ],
    "RecruitHeroResult": [
      "Conflict",
      "HallFull",
      "HallLevel",
      "InsufficientResources",
      "RecruitHeroSuccess"
    ],
    "RetireHeroResult": [
      "Conflict",
      "HeroAdventuring",
      "RetireHeroSuccess"
    ],
    "StartAdventureResult": [
      "AdventureOpen",
      "Conflict",
      "HallFull",
      "HeroAdventuring",
      "HeroDead",
      "HeroNotHere",
      "HeroRetired",
      "InsufficientResources",
      "Requires",
      "StartAdventureSuccess"
    ],
    "SubmitAdventureResult": [
      "AdventureDiscarded",
      "Conflict",
      "EngineUpdated",
      "SubmitAdventureSuccess"
    ]
  }
};
export default result;

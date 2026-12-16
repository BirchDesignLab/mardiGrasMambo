from qgis.core import QgsProcessingProvider

from .algorithms import CompareTrackAlgorithm, NearbyPlacesAlgorithm


class MardiGrasProvider(QgsProcessingProvider):
    def id(self):
        return "mardigras"

    def name(self):
        return "Mardi Gras Tools"

    def longName(self):
        return "Mardi Gras Tools: check parade routes"

    def loadAlgorithms(self):
        self.addAlgorithm(NearbyPlacesAlgorithm())
        self.addAlgorithm(CompareTrackAlgorithm())

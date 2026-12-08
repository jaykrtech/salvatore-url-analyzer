"""Print the sklearn phishing probability for each URL argument."""
import sys
import joblib
from ml.train import MODELS, matrix


def main():
    model = joblib.load(MODELS/'rf_baseline.joblib')
    for p in model.predict_proba(matrix(sys.argv[1:]))[:, 1]:
        print(float(p))


if __name__ == '__main__':
    main()

# The R half of reference/r_models.py: fits each case and writes R's numbers.
#   Rscript r_models.R in.json out.json
# The optimisers run to tighter limits than their defaults, so that the
# numbers are the maximum itself and not where the default stops.
suppressPackageStartupMessages({
  library(jsonlite); library(lme4); library(lmerTest); library(ordinal)
})
arg <- commandArgs(TRUE)
cases <- fromJSON(arg[1], simplifyVector = FALSE)
tight <- list(rhobeg = 0.2, rhoend = 1e-10, maxfun = 1e5)

frame <- function(case) {
  d <- as.data.frame(lapply(case$data, unlist), stringsAsFactors = FALSE)
  # levels in the order of the table, as in OpenDose
  for (k in names(d)) if (is.character(d[[k]])) d[[k]] <- factor(d[[k]], levels = unique(d[[k]]))
  d
}
# one entry per row of a coefficient table, the columns under short names
rows <- function(m, columns) {
  m <- as.data.frame(m)[, seq_along(columns), drop = FALSE]
  names(m) <- columns
  out <- lapply(seq_len(nrow(m)), function(i) as.list(m[i, , drop = FALSE]))
  setNames(out, trimws(rownames(m)))
}
variances <- function(m) {
  v <- as.data.frame(VarCorr(m))
  v <- v[is.na(v$var2) & v$grp != "Residual", ]
  lapply(seq_len(nrow(v)), function(i)
    list(group = sub("^.*:.*$", "nested", v$grp[i]), coefficient = v$var1[i], variance = v$vcov[i]))
}

fit <- list(
  lmm = function(case, d) {
    m <- lmerTest::lmer(as.formula(case$formula), d, REML = TRUE,
                        control = lmerControl(optimizer = "bobyqa", optCtrl = tight))
    one <- function(ddf) list(
      fixed = rows(coef(summary(m, ddf = ddf)), c("estimate", "se", "df", "t", "p")),
      anova = if (length(attr(terms(m), "term.labels")))
        rows(anova(m, type = 3, ddf = ddf)[, 3:6], c("dfn", "dfd", "f", "p")))
    list(satterthwaite = one("Satterthwaite"), kenward_roger = one("Kenward-Roger"),
         variances = variances(m), residual = sigma(m)^2, reml = as.numeric(REMLcrit(m)))
  },
  glmm = function(case, d) {
    one <- function(points) {
      m <- glmer(as.formula(case$formula), d, family = case$family, nAGQ = points,
                 control = glmerControl(optimizer = "bobyqa", optCtrl = tight))
      list(fixed = rows(coef(summary(m)), c("estimate", "se", "z", "p")),
           variances = variances(m), log_likelihood = as.numeric(logLik(m)))
    }
    setNames(lapply(case$points, one), as.character(unlist(case$points)))
  },
  ordinal = function(case, d) {
    m <- clm(as.formula(case$formula), data = d, link = "logit", control = clm.control(gradTol = 1e-10))
    list(coefficients = rows(coef(summary(m)), c("estimate", "se", "z", "p")),
         profile_ci = rows(confint(m, type = "profile"), c("lower", "upper")),
         log_likelihood = as.numeric(logLik(m)))
  },
  curve = function(case, d) {
    start <- list(bottom = min(d$y), top = max(d$y), ic50 = median(d$x[d$x > 0]), slope = 1)
    m <- nls(y ~ bottom + (top - bottom) / (1 + (x / ic50)^slope), d, start = start,
             algorithm = "port", control = nls.control(maxiter = 500))
    # again from there, to the last digits
    m <- nls(formula(m), d, start = as.list(coef(m)), algorithm = "port",
             control = nls.control(maxiter = 500, tol = 1e-10, scaleOffset = 1))
    list(parameters = rows(coef(summary(m)), c("estimate", "se")), ss = sum(residuals(m)^2))
  })

results <- lapply(cases, function(case) fit[[case$kind]](case, frame(case)))
versions <- c(list(R = paste(R.version$major, R.version$minor, sep = ".")),
              sapply(c("lme4", "lmerTest", "pbkrtest", "ordinal"),
                     function(p) as.character(packageVersion(p)), simplify = FALSE))
write_json(list(versions = versions, results = results), arg[2], digits = NA, auto_unbox = TRUE,
           null = "null")

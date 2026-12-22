# The R half of reference/r_models.py: fits each case and writes R's numbers.
#   Rscript r_models.R in.json out.json
# The optimisers run to tighter limits than their defaults, so that the
# numbers are the maximum itself and not where the default stops.
suppressPackageStartupMessages({
  library(jsonlite); library(lme4); library(lmerTest); library(ordinal)
  library(emmeans); library(cmprsk)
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

# the comparisons after a mixed model: within each family of means for
# Tukey, over every family together for the others
comparisons <- function(m, factors, ddf) {
  mode <- c(Satterthwaite = "satterthwaite", `Kenward-Roger` = "kenward-roger")[[ddf]]
  specs <- if (length(factors) == 2) list(
    a_means = factors[1], b_means = factors[2], cells = rev(factors),
    b_within_a = paste(factors[2], "|", factors[1]), a_within_b = paste(factors[1], "|", factors[2]))
    else list(a_means = factors[1])
  # cells in the order a1/b1, a1/b2, ...: the second factor changes fastest
  specs <- lapply(specs, function(s) as.formula(paste("~", paste(s, collapse = " * "))))
  lapply(specs, function(spec) {
    means <- suppressMessages(emmeans(m, spec, lmer.df = mode))
    one <- function(adjust) {
      d <- pairs(means)
      if (adjust == "tukey") summary(d, adjust = adjust, infer = TRUE)
      else summary(d, adjust = adjust, infer = TRUE, by = NULL)
    }
    all <- lapply(c(tukey = "tukey", bonferroni = "bonferroni", sidak = "sidak", holm = "holm",
                    fisher = "none"), one)
    short <- function(x) signif(x, 9)
    list(estimate = I(all$fisher$estimate), se = I(all$fisher$SE), df = I(all$fisher$df),
         p = lapply(all, function(s) I(short(s$p.value))),
         # emmeans gives Holm the Bonferroni limits; OpenDose gives none
         ci = lapply(all[names(all) != "holm"], function(s) short(cbind(s$lower.CL, s$upper.CL))))
  })
}

fit <- list(
  lmm = function(case, d) {
    m <- lmerTest::lmer(as.formula(case$formula), d, REML = TRUE,
                        control = lmerControl(optimizer = "bobyqa", optCtrl = tight))
    one <- function(ddf) list(
      fixed = rows(coef(summary(m, ddf = ddf)), c("estimate", "se", "df", "t", "p")),
      anova = if (length(attr(terms(m), "term.labels")))
        rows(anova(m, type = 3, ddf = ddf)[, 3:6], c("dfn", "dfd", "f", "p")),
      comparisons = if (isTRUE(case$compare)) comparisons(m, unlist(case$call$factors), ddf))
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
  },
  equation = function(case, d) {
    curve <- str2lang(case$formula)
    d$y <- signif(eval(curve, c(as.list(d), case$truth)) + d$noise, 8)
    formula <- as.formula(call("~", quote(y), curve))
    m <- nls(formula, d, start = case$truth, algorithm = "port", control = nls.control(maxiter = 500))
    m <- nls(formula, d, start = as.list(coef(m)), algorithm = "port",
             control = nls.control(maxiter = 500, tol = 1e-10, scaleOffset = 1, nDcentral = TRUE))
    list(parameters = rows(coef(summary(m)), c("estimate", "se")), ss = sum(residuals(m)^2), y = d$y)
  },
  competing = function(case, d) {
    m <- cuminc(d$time, d$event, d$group, cencode = 0)
    at <- timepoints(m, unlist(case$times))
    list(gray = rows(m$Tests, c("chi2", "p", "df")),
         cif = rows(at$est, paste0("t", unlist(case$times))),
         variance = rows(at$var, paste0("t", unlist(case$times))))
  })

results <- lapply(cases, function(case) fit[[case$kind]](case, frame(case)))
versions <- c(list(R = paste(R.version$major, R.version$minor, sep = ".")),
              sapply(c("lme4", "lmerTest", "pbkrtest", "emmeans", "ordinal", "cmprsk"),
                     function(p) as.character(packageVersion(p)), simplify = FALSE))
write_json(list(versions = versions, results = results), arg[2], digits = NA, auto_unbox = TRUE,
           null = "null", na = "null")

const planModel = require(
    "../models/membershipPlanModel"
);

const {
    endpoint
} = require("./membershipController");

const {
    validateId
} = require("../validators/membershipValidator");

const listPublic = endpoint(async (req, res) => {
    const plans = await planModel.listPlans();

    res.json({
        success: true,
        data: plans
    });
});

const listAdmin = endpoint(async (req, res) => {
    const adminId = validateId(String(req.user.id));

    const plans =
        await planModel.listPlans(adminId);

    res.json({
        success: true,
        data: plans
    });
});

const create = endpoint(async (req, res) => {
    const adminId = validateId(String(req.user.id));

    const result = await planModel.createPlan(
        adminId,
        req.body
    );

    res.status(201).json({
        success: true,
        data: result
    });
});

const update = endpoint(async (req, res) => {
    const adminId = validateId(String(req.user.id));
    const planId = validateId(req.params.id);

    const result = await planModel.updatePlan(
        adminId,
        planId,
        req.body
    );

    res.json({
        success: true,
        data: result
    });
});

module.exports = {
    listPublic,
    listAdmin,
    create,
    update
};

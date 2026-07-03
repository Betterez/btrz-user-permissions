const {describe, it, beforeEach, afterEach, mock} = require("node:test");
const assert = require("node:assert/strict");
const {SimpleDao, mockSimpleDao} = require("btrz-simple-dao");
const {UserPermissions} = require("../../index.js");

function createMockFn(impl = () => undefined) {
  const fn = mock.fn(impl);
  Object.defineProperty(fn, "callCount", {
    get() {
      return fn.mock.callCount();
    }
  });
  Object.defineProperty(fn, "args", {
    get() {
      return fn.mock.calls.map((call) => call.arguments);
    }
  });
  return fn;
}

describe("enhanceRequestUser()", () => {
  const userId = SimpleDao.objectId().toString();
  const mockJwtUser = {_id: userId, id: userId, name: "Test", last: "User", role: "test-role"};

  let simpleDao = null;

  /** @type {import("express").Request} */
  let mockRequest = {};
  /** @type {import("express").Response} */
  let mockResponse = {
    json: createMockFn()
  };
  let mockNext = createMockFn();

  let userPermission = null;
  let middleware = null;

  const config = {
    "testUser": {
      _id: "test-test"
    }
  };

  beforeEach(() => {
    mockRequest = {};
    mockResponse = {
      json: createMockFn()
    };
    mockNext = createMockFn();
  });

  afterEach(() => {
    simpleDao = null;
    mock.restoreAll();
  });

  describe("without user", () => {
    let mockLogger = null;

    beforeEach(() => {
      simpleDao = mockSimpleDao();
      /**
       * Manually overriding mockSimpleDao due to a conditional
       * bug if use falsy values
       */
      simpleDao.findById = () => {
        return Promise.resolve(null);
      };
      simpleDao.findOne = () => {
        return Promise.resolve(null);
      };
      mockLogger = {
        error: createMockFn()
      };
      mockRequest = {
        account: {
          accountId: "123123123"
        },
        user: {
          _id: "test-test"
        }
      };
      userPermission = new UserPermissions({simpleDao, logger: mockLogger}, config);
      middleware = userPermission.enhanceRequestUser();
    });

    it("should return the middleware function when called", () => {
      assert.equal(typeof userPermission.enhanceRequestUser, "function");
      assert.equal(typeof middleware, "function");
    });

    it("should call next if no user is set in req without errors", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockNext.callCount, 1);
      assert.equal(mockNext.args[0].length, 0);
    });

    it("should call next with an error if the user does not exist", async () => {
      mockRequest = {
        account: {
          accountId: "123"
        },
        user: {
          _id: "non-existent"
        }
      };
      await middleware(mockRequest, mockResponse, mockNext);
    });

    it("should log an error if trying to call a method without a permissions table", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      mockRequest.user.canRead("/test");
      assert.equal(mockNext.callCount, 1);
      assert.equal(mockNext.args[0].length, 0);
      assert.equal(mockLogger.error.callCount, 1);
      assert.equal(
        mockLogger.error.args[0][0],
        "userPermissionMiddleware: calling methods without permissions, please check your current account permissions table"
      );
    });
  });

  describe("with user", () => {
    const permissions = {
      "/admin/test/role": {
        create: false,
        read: true,
        update: true,
        delete: false
      },
      "/admin/other/role": {
        create: false,
        read: true,
        update: false,
        delete: true
      }
    };
    const mockPermissions = {
      "accountId": "accountId123123",
      "roleId": "administrator",
      ...permissions
    };
    const mockLogger = {
      error: createMockFn()
    };

    beforeEach(() => {
      mockRequest = {
        account: {
          accountId: "123123123"
        },
        user: {
          _id: "test-test",
          role: "administrator"
        }
      };
      simpleDao = mockSimpleDao({
        findById: {
          ...mockJwtUser,
          roles: {
            administrator: 1
          }
        },
        findOne: mockPermissions
      });
      userPermission = new UserPermissions({simpleDao, logger: mockLogger}, config);
      middleware = userPermission.enhanceRequestUser();
    });

    it("should call next without an error and enhance req.user", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockNext.callCount, 1);
      assert.equal(mockNext.args[0].length, 0);
      assert.equal(typeof mockRequest.user, "object");
      assert.deepEqual(mockRequest.user.permissions, mockPermissions);
      assert.equal(typeof mockRequest.user.canCreate, "function");
      assert.equal(typeof mockRequest.user.canRead, "function");
      assert.equal(typeof mockRequest.user.canUpdate, "function");
      assert.equal(typeof mockRequest.user.canDelete, "function");
    });

    it("should return false when calling canCreate for path /admin/test/role", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canCreate("/admin/test/role"), false);
    });

    it("should return true when calling canRead for path /admin/test/role", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canRead("/admin/test/role"), true);
    });

    it("should return false when calling canUpdate for path /admin/other/role", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canUpdate("/admin/other/role"), false);
    });

    it("should return true when calling canDelete for path /admin/other/role", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canDelete("/admin/other/role"), true);
    });

    it("should return false when calling canRead and log the error for an unknown path", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canRead("/admin/unknown/action"), false);
      assert.equal(mockLogger.error.callCount, 1);
      assert.equal(
        mockLogger.error.args[0][0],
        "userPermissionMiddleware: invalid or missing permission path /admin/unknown/action for the current user's permissions"
      );
    });

    it("should return false when calling canRead with an argument that is not a string", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockRequest.user.canRead({"hey": ["I broke stuff"]}), false);
    });
  });

  describe("in test enviroment", () => {
    let mockLogger = null;
    beforeEach(() => {
      simpleDao = mockSimpleDao();
      /**
       * Manually overriding mockSimpleDao due to a conditional
       * bug if use falsy values
       */
      simpleDao.findById = () => {
        return Promise.resolve(null);
      };
      simpleDao.findOne = () => {
        return Promise.resolve(null);
      };
      mockRequest = {
        account: {
          accountId: "123123123"
        },
        user: {
          _id: "test-test",
          role: "test-role"
        }
      };
      mockLogger = {
        error: createMockFn()
      };
      userPermission = new UserPermissions({simpleDao, logger: mockLogger}, config);
      middleware = userPermission.enhanceRequestUser();
    });

    it("should call next without an error if the user a testUser specified in config", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(mockNext.callCount, 1);
      assert.equal(mockNext.args[0].length, 0);
    });

    it("should enhance the req.user permissions with null if none in db for the testUser", async () => {
      await middleware(mockRequest, mockResponse, mockNext);
      assert.equal(typeof mockRequest.user, "object");
      assert.equal(mockRequest.user.permissions, null);
      assert.equal(typeof mockRequest.user.canCreate, "function");
      assert.equal(typeof mockRequest.user.canRead, "function");
      assert.equal(typeof mockRequest.user.canUpdate, "function");
      assert.equal(typeof mockRequest.user.canDelete, "function");
      assert.equal(mockNext.callCount, 1);
      assert.equal(mockNext.args[0].length, 0);
    });

    describe("with mock permissions data", () => {
      beforeEach(() => {
        simpleDao = mockSimpleDao({
          findOne: {
            "accountId": "123123123",
            "roleId": "test-role",
            "/admin/test/role": {
              create: false,
              read: true,
              update: true,
              delete: false
            }
          }
        });
        simpleDao.findById = null;
        mockRequest = {
          account: {
            accountId: "123123123"
          },
          user: {
            _id: "test-test",
            role: "test-role"
          }
        };
        const scopedMockLogger = {
          error: createMockFn()
        };
        userPermission = new UserPermissions({simpleDao, logger: scopedMockLogger}, config);
        middleware = userPermission.enhanceRequestUser();
      });

      it("should enhance the req.user permissions with mock data if present in db for the testUser", async () => {
        await middleware(mockRequest, mockResponse, mockNext);
        assert.equal(typeof mockRequest.user, "object");
        assert.ok(Object.hasOwn(mockRequest.user.permissions, "/admin/test/role"));
        assert.equal(mockNext.callCount, 1);
        assert.equal(mockNext.args[0].length, 0);
      });

      it("should return false when canCreate is called for path /admin/test/role", async () => {
        await middleware(mockRequest, mockResponse, mockNext);
        assert.equal(mockRequest.user.canCreate("/admin/test/role"), false);
      });

      it("should return true when canRead is called for path /admin/test/role", async () => {
        await middleware(mockRequest, mockResponse, mockNext);
        assert.equal(mockRequest.user.canRead("/admin/test/role"), true);
      });
    });
  });
});
